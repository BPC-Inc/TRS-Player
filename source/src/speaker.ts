/*
 * Plays the TRS-80's sound, once a person turns it on with a button.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { Machine } from "./machine";

const VOLUME = 0.15;
/** How far ahead sound is queued, in seconds, so that a late frame doesn't make a gap. */
const SOUND_DELAY = 0.06;

export class Speaker {
    private audio?: AudioContext;
    private isOn = false;
    private queuedUntil = 0;

    constructor(button: HTMLButtonElement) {
        button.addEventListener("click", () => {
            // Browsers only allow sound to start from a click.
            this.audio ??= new AudioContext();
            this.isOn = !this.isOn;
            if (this.isOn) this.audio.resume();
            button.textContent = this.isOn ? "Sound off" : "Sound on";
            button.setAttribute("aria-pressed", String(this.isOn));
        });
    }

    /** Plays what the machine has sounded since the last time, or only forgets it. */
    play(machine: Machine, isMuted = false): void {
        const audio = this.audio, sampleRate = audio?.sampleRate ?? 48000;
        const samples = machine.sound.take(machine.cpu.clock, machine.clockRate, sampleRate);
        if (!samples || !audio || !this.isOn || isMuted) return;
        const buffer = audio.createBuffer(1, samples.length, sampleRate);
        buffer.copyToChannel(samples.map(sample => sample * VOLUME), 0);
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(audio.destination);
        if (this.queuedUntil < audio.currentTime) this.queuedUntil = audio.currentTime + SOUND_DELAY;
        source.start(this.queuedUntil);
        this.queuedUntil += buffer.duration;
    }
}
