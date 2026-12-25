; The built-in test program: exercises the emulator without a Radio Shack ROM.
; Copyright (C) 2026 Steve Brown. MIT License.
;
; It takes the place of a Model III ROM. It uses the screen, the block characters, the
; keyboard, the timer interrupt and the sound output directly, and calls nothing.
; Assemble with z80asm; "npm run demo" does it and updates src/demo-rom.ts.

keys:	equ 0x3801	; first row of the keyboard; each next row doubles the low byte
shift:	equ 0x3880
screen:	equ 0x3c00
line:	equ 64
field:	equ screen + 8 * line	; the ball's box, 5 lines high
bottom:	equ 4			; the ball's last line and column in it
right:	equ 63
echo:	equ screen + 15 * line

ticks:	equ 0x4000	; counts down the 30 interrupts in a second
ballx:	equ 0x4001
bally:	equ 0x4002
stepx:	equ 0x4003
stepy:	equ 0x4004
last:	equ 0x4005	; the key that was down at the last look
typed:	equ 0x4006	; where on the bottom line the next character goes
stack:	equ 0x5000

	org 0
	di
	ld sp, stack
	jp start

	defs 0x38 - $
tick:	push af
	in a, (0xec)	; tell the timer it was heard
	ld a, (ticks)
	dec a
	ld (ticks), a
	pop af
	ei
	ret

start:	ld hl, screen
	ld de, screen + 1
	ld bc, 16 * line - 1
	ld (hl), ' '
	ldir

	ld hl, title
	ld de, screen
	call print
	ld hl, detail
	ld de, screen + line
	call print
	ld hl, clock
	ld de, screen + 13 * line
	call print
	ld hl, prompt
	ld de, screen + 14 * line
	call print

	ld hl, screen + 3 * line	; the printing characters
	ld a, 32
chars:	ld (hl), a
	inc hl
	inc a
	cp 128
	jr nz, chars
	ld hl, screen + 5 * line	; and the 64 block characters
blocks:	ld (hl), a
	inc hl
	inc a
	cp 192
	jr nz, blocks

	ld a, 131			; a line above and below the ball
	ld hl, field - line
	call rule
	ld a, 176
	ld hl, field + 4 * line
	call rule

	ld hl, first
	ld de, ticks
	ld bc, 6
	ldir
	ld hl, echo
	ld (typed), hl
	im 1
	ld a, 4		; let the timer interrupt
	out (0xe0), a
	ei

loop:	halt
	ld a, (ticks)
	or a
	call z, second
	ld a, (ticks)	; move the ball every other tick
	rra
	call c, ball
	call typing
	jr loop

first:	defb 30, 1, 0, 1, 1, 0	; ticks to last, in order

; Adds one to the seconds on the screen, carrying from digit to digit.
second:	ld a, 30
	ld (ticks), a
	ld hl, screen + 13 * line + 21
	ld b, 5
carry:	ld a, (hl)
	inc a
	ld (hl), a
	cp '9' + 1
	ret nz
	ld (hl), '0'
	dec hl
	djnz carry
	ret

; Moves the ball one place, turning it round at the edges.
ball:	call where
	ld (hl), ' '
	ld hl, ballx
	ld de, stepx
	ld b, right
	call move
	ld hl, bally
	ld de, stepy
	ld b, bottom - 1
	call move
	call where
	ld (hl), 191
	ret

; Adds the step at DE to the position at HL, which runs from 0 to B.
move:	ld a, (de)
	add a, (hl)
	ld (hl), a
	jr z, turn
	cp b
	ret nz
turn:	ld a, (de)
	neg
	ld (de), a
	ret

; HL = the ball's place on the screen.
where:	ld a, (bally)
	ld l, a
	ld h, 0
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ld de, field
	add hl, de
	ld a, (ballx)
	ld e, a
	ld d, 0
	add hl, de
	ret

; Shows a newly pressed key on the bottom line and beeps.
typing:	call scan
	ld hl, last
	cp (hl)
	ret z
	ld (hl), a
	or a
	ret z
	cp 13
	jr z, wipe
	cp 8
	jr z, rubout
	ld hl, (typed)
	ld (hl), a
	inc l
	jr z, beep	; the line is full: stay on its last place
	ld (typed), hl
	jr beep
rubout:	ld hl, (typed)
	ld a, l
	cp echo & 255
	jr z, beep
	dec hl
	ld (hl), ' '
	ld (typed), hl
	jr beep
wipe:	ld hl, echo
	ld (typed), hl
	ld b, line
wiping:	ld (hl), ' '
	inc hl
	djnz wiping

; About a twentieth of a second at 1000 Hz.
beep:	ld b, 50
wave:	ld a, 1
	out (0xff), a
	call half
	ld a, 2
	out (0xff), a
	call half
	djnz wave
	xor a
	out (0xff), a
	ret
half:	ld a, 60
wait:	dec a
	jr nz, wait
	ret

; A = the character for the key that is down, or 0.
scan:	ld de, plain
	ld a, (shift)
	or a
	jr z, look
	ld de, shifted
look:	ld hl, keys
row:	ld a, (hl)
	ld b, 8
bit:	rrca
	jr c, found
	inc de
	djnz bit
	sla l		; the next row; after the seventh, L is 80
	jp p, row
	xor a
	ret
found:	ld a, (de)
	ret

; Writes A on 64 places from HL.
rule:	ld b, line
ruling:	ld (hl), a
	inc hl
	djnz ruling
	ret

; Copies the text at HL, up to a zero, to DE.
print:	ld a, (hl)
	or a
	ret z
	ld (de), a
	inc hl
	inc de
	jr print

title:	defb "TRS-80 PLAYER: EMULATOR TEST PROGRAM", 0
detail:	defb "This is Z80 code running with no Radio Shack ROM.", 0
clock:	defb "Seconds running: 00000", 0
prompt:	defb "Type something. ENTER clears the line, left arrow rubs out.", 0

; Characters for the seven rows of keys. Zeros are keys that do nothing here.
plain:	defb "@abcdefghijklmnopqrstuvwxyz", 0, 0, 0, 0, 0
	defb "0123456789:;,-./", 13, 0, 0, 0, 0, 8, 0, " "
shifted: defb "@ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, 0, 0, 0, 0
	defb "0!"
	defb 34, 35, 36, 37, 38, 39	; the shifted 2 to 7, which are awkward to quote
	defb "()*+<=>?"
	defb 13, 0, 0, 0, 0, 8, 0, " "
