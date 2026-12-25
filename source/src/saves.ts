/*
 * Keeps what a program writes on its disk: in this browser, or on the site for everyone who plays,
 * like the scores of an arcade machine. The site's owner chooses which for each program.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { Disk, readDisk } from "./disk";
import { forgetDisk, keepDisk, keptDisk } from "./disk-store";

/** How long a disk must be left alone before its changes are kept, in milliseconds. */
const KEEP_DELAY = 500;
/** The longest message that browsers go on sending after the page closes, with some room. */
const MOST_KEPT_ALIVE = 60_000;

/** What the site answers. A sector is in base 64, by the name that Disk.sectors() gives it. */
interface SiteSaves {
    shared: boolean;
    token: string;
    sectors: Record<string, string>;
}

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), character => character.charCodeAt(0));

/** Tells versions of a disk file apart. It isn't for security. */
function fingerprint(bytes: Uint8Array): string {
    let hash = 0x811C9DC5;
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
    return (hash >>> 0).toString(16);
}

export class Saves {
    disk: Disk;
    /** Whether there is anything of the player's own to erase. */
    hasOwn = false;
    private readonly name: string;
    private site?: SiteSaves;
    /** The sectors as the site has them, as far as this page knows. */
    private known = new Map<string, Uint8Array>();
    private kept = 0;
    private seen = 0;
    private since = 0;

    /**
     * @param file the disk file as the site's owner made it
     * @param address where the file is
     * @param siteAddress where the site keeps shared saves, if it can
     * @param failed is told when something couldn't be kept
     */
    constructor(private readonly file: Uint8Array, private readonly address: URL, private readonly siteAddress: URL | undefined,
        private readonly failed: (text: string) => void) {
        this.disk = readDisk(file);
        // A new version of the file starts without the old one's changes.
        this.name = `${address.href}#${fingerprint(file)}`;
    }

    get isShared(): boolean {
        return this.site?.shared ?? false;
    }

    /** Puts what was kept on the disk. Call this before the computer starts, each time. */
    async load(): Promise<void> {
        // What is still on its way to being kept must not be lost.
        await this.keep();
        this.site = await this.ask();
        if (this.site?.shared) {
            this.disk = readDisk(this.file);
            this.disk.setSectors(new Map(Object.entries(this.site.sectors).map(([name, text]) => [name, fromBase64(text)])));
            this.known = this.disk.sectors();
        } else if (!this.hasOwn) {
            const own = await keptDisk(this.name);
            if (own) this.disk = readDisk(own);
            this.hasOwn = own !== undefined;
        }
        this.kept = this.seen = this.disk.version;
    }

    /** Call this often. It keeps changes once the program is done with them. */
    update(now: number): void {
        const { version } = this.disk;
        if (version !== this.seen) {
            this.seen = version;
            this.since = now;
        } else if (version !== this.kept && now - this.since >= KEEP_DELAY) {
            this.keep();
        }
    }

    /** Keeps changes now, for when there may be no later. */
    async keep(): Promise<void> {
        const { version } = this.disk;
        if (version === this.kept) return;
        this.kept = version;
        if (this.site?.shared) {
            await this.send(this.site);
        } else if (await keepDisk(this.name, this.disk.contents)) {
            this.hasOwn = true;
        } else {
            this.failed("This browser can't keep your saves, so they will be gone when you close the page.");
        }
    }

    /** Makes the disk as new again for this player. */
    async erase(): Promise<void> {
        await forgetDisk(this.name);
        this.hasOwn = false;
        this.disk = readDisk(this.file);
        this.kept = this.seen = this.disk.version;
    }

    private async ask(): Promise<SiteSaves | undefined> {
        if (!this.siteAddress) return undefined;
        const address = new URL(this.siteAddress);
        address.searchParams.set("file", this.address.href);
        try {
            const response = await fetch(address, { cache: "no-store" });
            if (response.ok) return await response.json();
        } catch {
            // Said below.
        }
        throw new Error("The saves on this site couldn't be loaded. Press Reset to try again.");
    }

    private async send(site: SiteSaves): Promise<void> {
        const now = this.disk.sectors();
        const changed = [...now].filter(([name, bytes]) => {
            const before = this.known.get(name);
            return before?.length !== bytes.length || bytes.some((byte, i) => byte !== before[i]);
        });
        if (!changed.length) return;
        const body = new URLSearchParams({
            file: this.address.href,
            token: site.token,
            sectors: JSON.stringify(Object.fromEntries(changed.map(([name, bytes]) => [name, toBase64(bytes)]))),
        });
        try {
            const keepalive = body.toString().length < MOST_KEPT_ALIVE;
            const response = await fetch(this.siteAddress!, { method: "POST", body, keepalive });
            if (!response.ok) throw new Error();
            this.known = now;
        } catch {
            this.failed("This couldn't be saved on the site.");
        }
    }
}
