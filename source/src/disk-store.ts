/*
 * Keeps disks in this browser, with what programs write on them.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
/** An old name, kept because a new one would lose the disks that players have already saved. */
const DATABASE = "trs80-prototype", DISKS = "disks";

function finished<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function open(): Promise<IDBDatabase> {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(DISKS);
    return finished(request);
}

let database: Promise<IDBDatabase> | undefined;

async function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    database ??= open();
    return (await database).transaction(DISKS, mode).objectStore(DISKS);
}

/** All the kept disks, as DMK files by name. There are none if the browser doesn't allow it. */
export async function keptDisks(): Promise<Map<string, Uint8Array>> {
    try {
        const disks = await store("readonly");
        const [names, files] = await Promise.all([finished(disks.getAllKeys()), finished(disks.getAll())]);
        return new Map(names.map((name, i) => [String(name), files[i] as Uint8Array]));
    } catch {
        return new Map();
    }
}

/** One kept disk, as a DMK file, or nothing. */
export async function keptDisk(name: string): Promise<Uint8Array | undefined> {
    try {
        return await finished((await store("readonly")).get(name));
    } catch {
        return undefined;
    }
}

/** Keeps a disk, in place of any with the same name. Returns whether that worked. */
export async function keepDisk(name: string, file: Uint8Array): Promise<boolean> {
    try {
        await finished((await store("readwrite")).put(file, name));
        return true;
    } catch {
        return false;
    }
}

export async function forgetDisk(name: string): Promise<void> {
    try {
        await finished((await store("readwrite")).delete(name));
    } catch {
        // It was never kept.
    }
}
