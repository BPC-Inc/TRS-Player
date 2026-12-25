/*
 * How fast the computer runs. Usually that is the speed of the real one, but it can hurry while a
 * program uses the disks, so that nobody has to wait as long as people did in 1980.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { Machine } from "./machine";

/** The most real time to spend on hurrying in each frame, in milliseconds, which leaves time to draw. */
const LONGEST_HURRY = 10;
/** The most that one frame can hurry through, in seconds on the TRS-80. It keeps the screen readable. */
const MOST_PER_FRAME = 1;
/** How much to run between looks at whether to go on hurrying, in seconds on the TRS-80. */
const STEP = 1 / 60;
/**
 * How long after the last use of a disk to go on hurrying, in seconds on the TRS-80. Until someone
 * presses a key they are waiting for the program to start, and it may think between files. After
 * that it may be a game that has just loaded a level, and must not run away.
 */
const AFTER_USE = { starting: 3, playing: 0.2 };

export class Pace {
    /** Whether the last frame hurried. Its sound would be a squeal. */
    hurried = false;
    private isPlaying = false;

    /**
     * @param betweenSteps called before each stretch that the computer runs
     * @param clock the real time in milliseconds
     */
    constructor(private readonly machine: Machine, private readonly canHurry: boolean,
        private readonly betweenSteps: () => void, private readonly clock = () => performance.now()) {}

    /** Runs the computer for one frame, which lasts this many seconds. */
    run(elapsed: number): void {
        const { machine } = this;
        this.betweenSteps();
        machine.run(elapsed * machine.clockRate);
        this.hurried = false;
        const start = this.clock();
        for (let done = elapsed; done < MOST_PER_FRAME && this.shouldHurry() && this.clock() - start < LONGEST_HURRY; done += STEP) {
            this.betweenSteps();
            machine.run(STEP * machine.clockRate);
            this.hurried = true;
        }
    }

    private shouldHurry(): boolean {
        // A key is held for as long as a person holds it, which must not seem longer to the program.
        if (this.machine.keyboard.busy) {
            this.isPlaying = true;
            return false;
        }
        return this.canHurry && this.machine.usedDisksWithin(this.isPlaying ? AFTER_USE.playing : AFTER_USE.starting);
    }
}
