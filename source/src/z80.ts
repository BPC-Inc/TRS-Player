/*
 * Z80 processor core.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 *
 * Written from Zilog's Z80 CPU User Manual (UM0080) and Sean Young's "The Undocumented
 * Z80 Documented". An opcode is taken apart into its bit fields (xx yyy zzz) and each
 * field is acted on directly, so there is no table of 256 handlers.
 *
 * Time is counted in T-states as the bus is used: every fetch, read, write and port access
 * adds its own cost, and an instruction adds only the extra internal states it needs.
 */

export interface Bus {
    read(address: number): number;
    write(address: number, value: number): void;
    input(port: number): number;
    output(port: number, value: number): void;
}

// Flag bits.
const CARRY = 0x01, SUBTRACT = 0x02, PARITY = 0x04, BIT3 = 0x08;
const HALF = 0x10, BIT5 = 0x20, ZERO = 0x40, SIGN = 0x80;
const UNDOCUMENTED = BIT3 | BIT5;

// Places in the register file. The first eight are in the order opcodes number them,
// except that number 6, which opcodes use for (HL), holds the flags.
const B = 0, C = 1, D = 2, H = 4, L = 5, F = 6, A = 7, IXH = 8, IYH = 10;

/** What a DD or FD prefix adds to H and L's places to reach IX or IY. */
const PLAIN = 0, USE_IX = IXH - H, USE_IY = IYH - H;

/** Sign, zero, parity and the two undocumented flags for every byte. */
const LOGIC_FLAGS = new Uint8Array(256);
for (let value = 0; value < 256; value++) {
    let ones = 0;
    for (let bits = value; bits; bits >>= 1) ones += bits & 1;
    LOGIC_FLAGS[value] = (value & (SIGN | UNDOCUMENTED)) | (value ? 0 : ZERO) | (ones & 1 ? 0 : PARITY);
}
/** The same without parity, for arithmetic, where that flag means overflow. */
const SIGN_FLAGS = LOGIC_FLAGS.map(flags => flags & ~PARITY);

const signed = (value: number): number => (value << 24) >> 24;

export class Z80 {
    readonly r = new Uint8Array(12);
    /** B, C, D, E, H, L, F, A of the alternate set. */
    readonly alternate = new Uint8Array(8);
    pc = 0;
    sp = 0xFFFF;
    i = 0;
    refresh = 0;
    /** The internal address latch (WZ), visible only through two undocumented flags. */
    wz = 0;
    iff1 = false;
    iff2 = false;
    interruptMode = 0;
    halted = false;
    /** T-states since the processor was made. */
    clock = 0;
    /** Level of the maskable interrupt line. */
    irq = false;
    private nmiPending = false;
    private afterEI = false;
    private index = PLAIN;

    constructor(private readonly bus: Bus) {
        this.r[A] = this.r[F] = 0xFF;
    }

    reset(): void {
        this.pc = this.i = this.refresh = this.interruptMode = 0;
        this.iff1 = this.iff2 = this.halted = this.nmiPending = this.afterEI = false;
    }

    nmi(): void {
        this.nmiPending = true;
    }

    // ---- Register pairs ----

    private pair(high: number): number {
        return this.r[high] << 8 | this.r[high + 1];
    }

    private setPair(high: number, value: number): void {
        this.r[high] = value >> 8;
        this.r[high + 1] = value;
    }

    get af(): number { return this.r[A] << 8 | this.r[F]; }
    set af(value: number) { this.r[A] = value >> 8; this.r[F] = value; }
    get bc(): number { return this.pair(B); }
    set bc(value: number) { this.setPair(B, value); }
    get de(): number { return this.pair(D); }
    set de(value: number) { this.setPair(D, value); }
    get hl(): number { return this.pair(H); }
    set hl(value: number) { this.setPair(H, value); }
    get ix(): number { return this.pair(IXH); }
    set ix(value: number) { this.setPair(IXH, value); }
    get iy(): number { return this.pair(IYH); }
    set iy(value: number) { this.setPair(IYH, value); }

    /** HL, or the index register that a prefix put in its place. */
    private get pointer(): number { return this.pair(H + this.index); }
    private set pointer(value: number) { this.setPair(H + this.index, value); }

    /** The pair an opcode numbers p: BC, DE, HL, SP. */
    private getPair(p: number): number {
        return p === 3 ? this.sp : p === 2 ? this.pointer : this.pair(p * 2);
    }

    private putPair(p: number, value: number): void {
        if (p === 3) this.sp = value & 0xFFFF;
        else if (p === 2) this.pointer = value;
        else this.setPair(p * 2, value);
    }

    // ---- Bus access, which is also what makes time pass ----

    private fetch(): number {
        const opcode = this.bus.read(this.pc);
        this.pc = (this.pc + 1) & 0xFFFF;
        this.countRefresh();
        this.clock += 4;
        return opcode;
    }

    private countRefresh(): void {
        this.refresh = (this.refresh & 0x80) | ((this.refresh + 1) & 0x7F);
    }

    private load(address: number): number {
        this.clock += 3;
        return this.bus.read(address);
    }

    private store(address: number, value: number): void {
        this.clock += 3;
        this.bus.write(address, value & 0xFF);
    }

    private loadWord(address: number): number {
        const low = this.load(address);
        return low | this.load((address + 1) & 0xFFFF) << 8;
    }

    private storeWord(address: number, value: number): void {
        this.store(address, value);
        this.store((address + 1) & 0xFFFF, value >> 8);
    }

    private operand(): number {
        const value = this.load(this.pc);
        this.pc = (this.pc + 1) & 0xFFFF;
        return value;
    }

    private operandWord(): number {
        const low = this.operand();
        return low | this.operand() << 8;
    }

    private input(port: number): number {
        this.clock += 4;
        return this.bus.input(port) & 0xFF;
    }

    private output(port: number, value: number): void {
        this.clock += 4;
        this.bus.output(port, value);
    }

    private push(value: number): void {
        this.sp = (this.sp - 1) & 0xFFFF;
        this.store(this.sp, value >> 8);
        this.sp = (this.sp - 1) & 0xFFFF;
        this.store(this.sp, value);
    }

    private pop(): number {
        const value = this.loadWord(this.sp);
        this.sp = (this.sp + 2) & 0xFFFF;
        return value;
    }

    private jump(address: number): void {
        this.pc = this.wz = address;
    }

    private call(address: number): void {
        this.clock += 1;
        this.push(this.pc);
        this.jump(address);
    }

    /** Address of an (HL) operand, reading the displacement if it is (IX+d) or (IY+d). */
    private operandAddress(internalStates = 5): number {
        if (this.index === PLAIN) return this.pair(H);
        this.wz = (this.pointer + signed(this.operand())) & 0xFFFF;
        this.clock += internalStates;
        return this.wz;
    }

    /** Condition codes NZ Z NC C PO PE P M. */
    private condition(code: number): boolean {
        const mask = [ZERO, CARRY, PARITY, SIGN][code >> 1];
        return ((this.r[F] & mask) !== 0) === ((code & 1) === 1);
    }

    // ---- Arithmetic ----

    private add(value: number, carry: number): void {
        const a = this.r[A], sum = a + value + carry;
        this.r[A] = sum;
        this.r[F] = SIGN_FLAGS[sum & 0xFF] | ((a ^ value ^ sum) & HALF)
            | ((a ^ sum) & (value ^ sum) & 0x80 ? PARITY : 0) | (sum > 0xFF ? CARRY : 0);
    }

    /** Sets the flags for A - value - carry and returns the result, leaving A alone. */
    private subtract(value: number, carry: number): number {
        const a = this.r[A], difference = a - value - carry;
        this.r[F] = SIGN_FLAGS[difference & 0xFF] | SUBTRACT | ((a ^ value ^ difference) & HALF)
            | ((a ^ value) & (a ^ difference) & 0x80 ? PARITY : 0) | (difference < 0 ? CARRY : 0);
        return difference;
    }

    /** The eight accumulator operations: ADD ADC SUB SBC AND XOR OR CP. */
    private accumulate(operation: number, value: number): void {
        const r = this.r, carry = r[F] & CARRY;
        switch (operation) {
            case 0: this.add(value, 0); break;
            case 1: this.add(value, carry); break;
            case 2: r[A] = this.subtract(value, 0); break;
            case 3: r[A] = this.subtract(value, carry); break;
            case 4: r[A] &= value; r[F] = LOGIC_FLAGS[r[A]] | HALF; break;
            case 5: r[A] ^= value; r[F] = LOGIC_FLAGS[r[A]]; break;
            case 6: r[A] |= value; r[F] = LOGIC_FLAGS[r[A]]; break;
            default:
                // CP takes the undocumented flags from the operand, not the result.
                this.subtract(value, 0);
                r[F] = (r[F] & ~UNDOCUMENTED) | (value & UNDOCUMENTED);
        }
    }

    private increment(value: number): number {
        const result = (value + 1) & 0xFF;
        this.r[F] = (this.r[F] & CARRY) | SIGN_FLAGS[result]
            | ((result & 0x0F) === 0 ? HALF : 0) | (result === 0x80 ? PARITY : 0);
        return result;
    }

    private decrement(value: number): number {
        const result = (value - 1) & 0xFF;
        this.r[F] = (this.r[F] & CARRY) | SUBTRACT | SIGN_FLAGS[result]
            | ((result & 0x0F) === 0x0F ? HALF : 0) | (result === 0x7F ? PARITY : 0);
        return result;
    }

    private addPairs(value: number): void {
        const base = this.pointer, sum = base + value;
        this.clock += 7;
        this.wz = (base + 1) & 0xFFFF;
        this.r[F] = (this.r[F] & (SIGN | ZERO | PARITY)) | ((sum >> 8) & UNDOCUMENTED)
            | (((base ^ value ^ sum) >> 8) & HALF) | (sum > 0xFFFF ? CARRY : 0);
        this.pointer = sum;
    }

    /** ADC HL and SBC HL. */
    private carryPairs(value: number, adding: boolean): void {
        const base = this.hl, carry = this.r[F] & CARRY;
        const result = adding ? base + value + carry : base - value - carry;
        const overflow = (base ^ result) & (adding ? value ^ result : base ^ value) & 0x8000;
        this.clock += 7;
        this.wz = (base + 1) & 0xFFFF;
        this.hl = result;
        this.r[F] = ((result >> 8) & (SIGN | UNDOCUMENTED)) | (result & 0xFFFF ? 0 : ZERO)
            | (((base ^ value ^ result) >> 8) & HALF) | (overflow ? PARITY : 0)
            | (adding ? 0 : SUBTRACT) | (result & 0x10000 ? CARRY : 0);
    }

    private decimalAdjust(): void {
        const a = this.r[A], flags = this.r[F];
        let correction = 0, carry = flags & CARRY;
        if ((flags & HALF) || (a & 0x0F) > 9) correction = 0x06;
        if (carry || a > 0x99) {
            correction |= 0x60;
            carry = CARRY;
        }
        const result = (flags & SUBTRACT ? a - correction : a + correction) & 0xFF;
        this.r[A] = result;
        this.r[F] = LOGIC_FLAGS[result] | ((a ^ result) & HALF) | (flags & SUBTRACT) | carry;
    }

    /** The eight CB-prefix shifts: RLC RRC RL RR SLA SRA SLL SRL. */
    private shift(operation: number, value: number): number {
        const goingRight = (operation & 1) === 1;
        const carryOut = goingRight ? value & 1 : value >> 7;
        const carryIn = this.r[F] & CARRY;
        let entering: number;
        switch (operation) {
            case 0: case 1: entering = carryOut; break;
            case 2: case 3: entering = carryIn; break;
            case 5: entering = value >> 7; break;
            case 6: entering = 1; break;
            default: entering = 0;
        }
        const result = goingRight ? value >> 1 | entering << 7 : (value << 1 | entering) & 0xFF;
        this.r[F] = LOGIC_FLAGS[result] | carryOut;
        return result;
    }

    /** RLCA, RRCA, RLA and RRA: like the CB versions, but keeping S, Z and P. */
    private shiftAccumulator(operation: number): void {
        const kept = this.r[F] & (SIGN | ZERO | PARITY);
        this.r[A] = this.shift(operation, this.r[A]);
        this.r[F] = kept | (this.r[A] & UNDOCUMENTED) | (this.r[F] & CARRY);
    }

    // ---- Running ----

    /** Runs one instruction, or takes one interrupt, and returns the T-states it used. */
    step(): number {
        const started = this.clock;
        if (this.nmiPending) {
            this.nmiPending = false;
            this.beginInterrupt();
            this.iff1 = false;
            this.clock += 5;
            this.push(this.pc);
            this.jump(0x0066);
        } else if (this.irq && this.iff1 && !this.afterEI) {
            this.beginInterrupt();
            this.iff1 = this.iff2 = false;
            this.clock += 7;
            this.push(this.pc);
            // Nothing drives the bus during the acknowledge, so it reads FF: RST 38H in mode 0.
            this.jump(this.interruptMode === 2 ? this.loadWord(this.i << 8 | 0xFF) : 0x0038);
        } else {
            this.afterEI = false;
            this.index = PLAIN;
            this.execute(this.fetch());
        }
        return this.clock - started;
    }

    private beginInterrupt(): void {
        if (this.halted) {
            this.halted = false;
            this.pc = (this.pc + 1) & 0xFFFF;
        }
        this.countRefresh();
    }

    private execute(opcode: number): void {
        while (opcode === 0xDD || opcode === 0xFD) {
            this.index = opcode === 0xDD ? USE_IX : USE_IY;
            opcode = this.fetch();
        }
        const y = (opcode >> 3) & 7, z = opcode & 7;
        switch (opcode >> 6) {
            case 0: this.executeLow(y, z); break;
            case 1: this.executeLoad(y, z); break;
            case 2: this.accumulate(y, this.readOperand(z)); break;
            default: this.executeHigh(y, z);
        }
    }

    /** Place of 8-bit register number n, where H and L may stand for halves of IX or IY. */
    private place(n: number): number {
        return n === H || n === L ? n + this.index : n;
    }

    private readOperand(n: number): number {
        return n === 6 ? this.load(this.operandAddress()) : this.r[this.place(n)];
    }

    /** Opcodes 40-7F: LD r,r and HALT. */
    private executeLoad(y: number, z: number): void {
        if (y === 6 && z === 6) {
            this.halted = true;
            this.pc = (this.pc - 1) & 0xFFFF;
        } else if (y === 6) {
            // With an index prefix, the other register is a real H or L.
            this.store(this.operandAddress(), this.r[z]);
        } else if (z === 6) {
            this.r[y] = this.load(this.operandAddress());
        } else {
            this.r[this.place(y)] = this.r[this.place(z)];
        }
    }

    /** Opcodes 00-3F. */
    private executeLow(y: number, z: number): void {
        const r = this.r, p = y >> 1, second = (y & 1) === 1;
        switch (z) {
            case 0: this.relativeJump(y); break;
            case 1:
                if (second) this.addPairs(this.getPair(p));
                else this.putPair(p, this.operandWord());
                break;
            case 2: this.indirectLoad(p, second); break;
            case 3:
                this.clock += 2;
                this.putPair(p, (this.getPair(p) + (second ? -1 : 1)) & 0xFFFF);
                break;
            case 4: case 5: {
                const change = z === 4 ? this.increment : this.decrement;
                if (y === 6) {
                    const address = this.operandAddress();
                    const result = change.call(this, this.load(address));
                    this.clock += 1;
                    this.store(address, result);
                } else {
                    const place = this.place(y);
                    r[place] = change.call(this, r[place]);
                }
                break;
            }
            case 6:
                if (y === 6) {
                    // Working out IX+d overlaps with fetching the value.
                    const address = this.operandAddress(0);
                    const value = this.operand();
                    if (this.index !== PLAIN) this.clock += 2;
                    this.store(address, value);
                } else {
                    r[this.place(y)] = this.operand();
                }
                break;
            default:
                switch (y) {
                    case 4: this.decimalAdjust(); break;
                    case 5:
                        r[A] ^= 0xFF;
                        r[F] = (r[F] & ~UNDOCUMENTED) | HALF | SUBTRACT | (r[A] & UNDOCUMENTED);
                        break;
                    case 6: case 7: {
                        const carry = r[F] & CARRY;
                        r[F] = (r[F] & (SIGN | ZERO | PARITY)) | (r[A] & UNDOCUMENTED)
                            | (y === 6 ? CARRY : carry ? HALF : CARRY);
                        break;
                    }
                    default: this.shiftAccumulator(y);
                }
        }
    }

    /** NOP, EX AF,AF', DJNZ, JR and JR cc. */
    private relativeJump(y: number): void {
        if (y === 0) return;
        if (y === 1) {
            this.swap(F);
            this.swap(A);
            return;
        }
        if (y === 2) this.clock += 1;
        const distance = signed(this.operand());
        const taken = y === 2 ? --this.r[B] !== 0 : y === 3 || this.condition(y - 4);
        if (taken) {
            this.clock += 5;
            this.jump((this.pc + distance) & 0xFFFF);
        }
    }

    private swap(place: number): void {
        const value = this.r[place];
        this.r[place] = this.alternate[place];
        this.alternate[place] = value;
    }

    /** LD between A or HL and memory at (BC), (DE) or (nn). */
    private indirectLoad(p: number, loading: boolean): void {
        const address = p < 2 ? this.pair(p * 2) : this.operandWord();
        this.wz = (address + 1) & 0xFFFF;
        if (p === 2) {
            if (loading) this.pointer = this.loadWord(address);
            else this.storeWord(address, this.pointer);
        } else if (loading) {
            this.r[A] = this.load(address);
        } else {
            this.store(address, this.r[A]);
            this.wz = this.r[A] << 8 | (this.wz & 0xFF);
        }
    }

    /** Opcodes C0-FF. */
    private executeHigh(y: number, z: number): void {
        const p = y >> 1, second = (y & 1) === 1;
        switch (z) {
            case 0:
                this.clock += 1;
                if (this.condition(y)) this.jump(this.pop());
                break;
            case 1:
                if (!second) {
                    if (p === 3) this.af = this.pop();
                    else this.putPair(p, this.pop());
                } else if (p === 0) {
                    this.jump(this.pop());
                } else if (p === 1) {
                    for (let place = B; place <= L; place++) this.swap(place);
                } else if (p === 2) {
                    this.pc = this.pointer;
                } else {
                    this.clock += 2;
                    this.sp = this.pointer;
                }
                break;
            case 2:
                this.wz = this.operandWord();
                if (this.condition(y)) this.pc = this.wz;
                break;
            case 3: this.executeMixed(y); break;
            case 4: {
                this.wz = this.operandWord();
                if (this.condition(y)) this.call(this.wz);
                break;
            }
            case 5:
                if (!second) {
                    this.clock += 1;
                    this.push(p === 3 ? this.af : this.getPair(p));
                } else if (p === 0) {
                    this.call(this.operandWord());
                } else {
                    // DD and FD never get this far, so this is ED.
                    this.index = PLAIN;
                    this.executeExtended(this.fetch());
                }
                break;
            case 6: this.accumulate(y, this.operand()); break;
            default: this.call(y * 8);
        }
    }

    /** JP nn, CB prefix, OUT (n),A, IN A,(n), EX (SP),HL, EX DE,HL, DI, EI. */
    private executeMixed(y: number): void {
        const a = this.r[A];
        switch (y) {
            case 0: this.jump(this.operandWord()); break;
            case 1: this.executeBits(); break;
            case 2: {
                const port = this.operand();
                this.output(a << 8 | port, a);
                this.wz = a << 8 | ((port + 1) & 0xFF);
                break;
            }
            case 3: {
                const port = a << 8 | this.operand();
                this.r[A] = this.input(port);
                this.wz = (port + 1) & 0xFFFF;
                break;
            }
            case 4: {
                const value = this.loadWord(this.sp);
                this.clock += 3;
                this.storeWord(this.sp, this.pointer);
                this.pointer = this.wz = value;
                break;
            }
            case 5: {
                // Always the real HL, even after an index prefix.
                const de = this.de;
                this.de = this.hl;
                this.hl = de;
                break;
            }
            case 6: this.iff1 = this.iff2 = false; break;
            default:
                this.iff1 = this.iff2 = true;
                this.afterEI = true;
        }
    }

    /** The CB prefix: shifts, BIT, RES and SET. */
    private executeBits(): void {
        const indexed = this.index !== PLAIN;
        let address = this.hl, opcode: number;
        if (indexed) {
            address = this.operandAddress(0);
            opcode = this.operand();
            this.clock += 2;
        } else {
            opcode = this.fetch();
        }
        const group = opcode >> 6, bit = (opcode >> 3) & 7, z = opcode & 7;
        const inMemory = indexed || z === 6;
        const value = inMemory ? this.load(address) : this.r[z];
        if (inMemory) this.clock += 1;

        if (group === 1) {
            const tested = value & 1 << bit;
            const source = inMemory ? this.wz >> 8 : value;
            this.r[F] = (this.r[F] & CARRY) | HALF | (tested & SIGN)
                | (tested ? 0 : ZERO | PARITY) | (source & UNDOCUMENTED);
            return;
        }
        const result = group === 0 ? this.shift(bit, value)
            : group === 2 ? value & ~(1 << bit) : value | 1 << bit;
        if (inMemory) this.store(address, result);
        // The indexed forms also copy the result to a register, unless the field says (HL).
        if (z !== 6) this.r[z] = result;
    }

    /** The ED prefix. Unlisted opcodes do nothing. */
    private executeExtended(opcode: number): void {
        const r = this.r, y = (opcode >> 3) & 7, z = opcode & 7;
        const p = y >> 1, second = (y & 1) === 1;
        if (opcode >= 0xA0 && opcode < 0xC0 && y >= 4 && z < 4) {
            this.executeBlock(z, second ? -1 : 1, y >= 6);
            return;
        }
        if (opcode >> 6 !== 1) return;
        switch (z) {
            case 0: {
                const value = this.input(this.bc);
                this.wz = (this.bc + 1) & 0xFFFF;
                r[F] = LOGIC_FLAGS[value] | (r[F] & CARRY);
                if (y !== 6) r[y] = value;
                break;
            }
            case 1:
                this.output(this.bc, y === 6 ? 0 : r[y]);
                this.wz = (this.bc + 1) & 0xFFFF;
                break;
            case 2: this.carryPairs(this.getPair(p), second); break;
            case 3: {
                const address = this.operandWord();
                this.wz = (address + 1) & 0xFFFF;
                if (second) this.putPair(p, this.loadWord(address));
                else this.storeWord(address, this.getPair(p));
                break;
            }
            case 4: {
                const value = r[A];
                r[A] = 0;
                r[A] = this.subtract(value, 0);
                break;
            }
            case 5:
                this.iff1 = this.iff2;
                this.jump(this.pop());
                break;
            case 6: this.interruptMode = [0, 0, 1, 2][y & 3]; break;
            default: this.executeSpecial(y);
        }
    }

    /** LD I,A  LD R,A  LD A,I  LD A,R  RRD  RLD. */
    private executeSpecial(y: number): void {
        const r = this.r;
        if (y < 4) {
            this.clock += 1;
            if (y === 0) this.i = r[A];
            else if (y === 1) this.refresh = r[A];
            else {
                r[A] = y === 2 ? this.i : this.refresh;
                r[F] = (r[F] & CARRY) | SIGN_FLAGS[r[A]] | (this.iff2 ? PARITY : 0);
            }
        } else if (y < 6) {
            const address = this.hl, value = this.load(address), a = r[A];
            const right = y === 4;
            r[A] = (a & 0xF0) | (right ? value & 0x0F : value >> 4);
            this.clock += 4;
            this.store(address, right ? (a & 0x0F) << 4 | value >> 4 : value << 4 | (a & 0x0F));
            this.wz = (address + 1) & 0xFFFF;
            r[F] = LOGIC_FLAGS[r[A]] | (r[F] & CARRY);
        }
    }

    /** LDI, CPI, INI, OUTI, their decrementing forms, and their repeating forms. */
    private executeBlock(kind: number, direction: number, repeating: boolean): void {
        const r = this.r, address = this.hl;
        let again: boolean;
        if (kind === 0) {
            const value = this.load(address);
            this.store(this.de, value);
            this.clock += 2;
            this.de += direction;
            this.bc -= 1;
            const sum = value + r[A];
            again = this.bc !== 0;
            r[F] = (r[F] & (SIGN | ZERO | CARRY)) | (again ? PARITY : 0)
                | (sum & BIT3) | (sum & 0x02 ? BIT5 : 0);
        } else if (kind === 1) {
            const value = this.load(address), carry = r[F] & CARRY;
            this.clock += 5;
            this.bc -= 1;
            const difference = this.subtract(value, 0) & 0xFF;
            const adjusted = difference - (r[F] & HALF ? 1 : 0);
            again = this.bc !== 0 && difference !== 0;
            r[F] = (r[F] & (SIGN | ZERO | HALF)) | SUBTRACT | carry | (this.bc ? PARITY : 0)
                | (adjusted & BIT3) | (adjusted & 0x02 ? BIT5 : 0);
            this.wz = (this.wz + direction) & 0xFFFF;
        } else {
            let value: number, offset: number;
            this.clock += 1;
            if (kind === 2) {
                value = this.input(this.bc);
                this.wz = (this.bc + direction) & 0xFFFF;
                this.store(address, value);
                r[B]--;
                offset = (r[C] + direction) & 0xFF;
            } else {
                value = this.load(address);
                r[B]--;
                this.output(this.bc, value);
                this.wz = (this.bc + direction) & 0xFFFF;
                offset = (address + direction) & 0xFF;
            }
            const sum = value + offset;
            again = r[B] !== 0;
            r[F] = SIGN_FLAGS[r[B]] | (value & 0x80 ? SUBTRACT : 0)
                | (sum > 0xFF ? HALF | CARRY : 0) | (LOGIC_FLAGS[(sum & 7) ^ r[B]] & PARITY);
        }
        this.hl = address + direction;
        if (repeating && again) {
            this.clock += 5;
            this.pc = (this.pc - 2) & 0xFFFF;
            if (kind < 2) this.wz = (this.pc + 1) & 0xFFFF;
        }
    }
}
