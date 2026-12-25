/*
 * Sound: programs make it by switching the cassette output between three voltages.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */

/** Output for each value of the two cassette bits. Zero is the resting voltage. */
const VOLTAGE = [0, 1, -1, 0];

export class Sound {
    private changes: { clock: number; voltage: number }[] = [];
    private voltage = 0;
    private from = 0;

    /** Called when a program writes the cassette bits. */
    set(clock: number, bits: number): void {
        const voltage = VOLTAGE[bits & 3];
        const latest = this.changes.length ? this.changes[this.changes.length - 1].voltage : this.voltage;
        if (voltage !== latest) this.changes.push({ clock, voltage });
    }

    /**
     * Turns everything since the last call into samples, each the average voltage over its
     * stretch of time. Returns undefined if nothing was heard.
     */
    take(clock: number, clockRate: number, sampleRate: number): Float32Array | undefined {
        const changes = this.changes, from = this.from;
        const length = Math.round((clock - from) * sampleRate / clockRate);
        this.changes = [];
        this.from = clock;
        if (!changes.length || length <= 0) {
            if (changes.length) this.voltage = changes[changes.length - 1].voltage;
            return undefined;
        }
        const samples = new Float32Array(length), width = (clock - from) / length;
        let next = 0, at = from;
        for (let i = 0; i < length; i++) {
            const end = from + (i + 1) * width;
            let area = 0;
            while (next < changes.length && changes[next].clock < end) {
                const change = changes[next++];
                area += this.voltage * (change.clock - at);
                at = change.clock;
                this.voltage = change.voltage;
            }
            samples[i] = (area + this.voltage * (end - at)) / width;
            at = end;
        }
        this.voltage = changes[changes.length - 1].voltage;
        return samples;
    }
}
