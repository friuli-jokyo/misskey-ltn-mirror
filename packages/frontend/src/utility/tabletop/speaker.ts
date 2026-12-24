/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Point } from 'misskey-games';

export type Sound =
	| { kind: 'touch'; from: Point; at: Point; pace: number }
	| { kind: 'press' | 'knock' | 'call' | 'win' | 'lose'; at: Point };
export type Audience = { listener: Point; halfWidth: number };
type Position = { pan: number; distance: number };

type HeardTouch = { kind: 'touch'; from: Position; at: Position; pace: number; cards: number };
type HeardSound =
	| HeardTouch
	| { kind: Exclude<Sound['kind'], 'touch'>; at: Position };

type Strike = { strength: number; gain: number; cards?: number };

const EAR = 4;
const BRISK = 32;
const LOUDNESS = 1 / 4;
const ATTACK = 1 / 4096;
const CONTACT = 1 / 512;
const GAP = 1 / 256;
const SPAN = 1 / 128;
const THUD = { decay: 1 / 192, frequency: 200, gain: 1 / 2 };
const RUSTLE = { decay: 1 / 32, gain: 1 / 8 };
const RESONANCES = [{ frequency: 570, gain: 3 / 4 }, { frequency: 1200, gain: 3 / 2 }, { frequency: 1950, gain: 3 / 2 }];
const SHARPNESS = 12;
const BRIGHT = 16000;
const OCTAVES = Array.from({ length: 10 }, (_, octave) => 50 * 2 ** octave);
const SLOPE = 0.9;
const BAR = [1, 2.76, 5.4];
const WOOD = {
	modes: [{ frequency: 420, gain: 0.135 }, { frequency: 930, gain: 0.225 }, { frequency: 1040, gain: 0.3 }, { frequency: 1640, gain: 0.375 }, { frequency: 2420, gain: 0.34 }, { frequency: 3900, gain: 0.225 }],
	grain: 1.09,
	quality: 40,
	gain: 1,
	click: { frequency: 4000, broad: 0.7, decay: 1 / 1024, gain: 3 },
};
const HALL = { decay: 1 / 8, bright: 4000, gain: 1 / 8 };
const SPREAD = 1 / 2;
const TONIC = 523.25;
const BEAT = 1 / 8;
const RING = 1 / 4;
const SILENCE = 8;
const TUNES = {
	call: { steps: [0, 7], pause: 0, gain: 1 / 8 },
	win: { steps: [0, 4, 7], pause: BEAT, gain: 1 / 8 },
	lose: { steps: [0, -5], pause: BEAT, gain: 1 / 16 },
};

export function hear(sounds: Sound[], { listener, halfWidth }: Audience): HeardSound[] {
	const position = ({ x, y }: Point): Position => ({ pan: (x - listener.x) / halfWidth, distance: listener.y - y });
	const touches: { middle: Point; heard: HeardTouch }[] = [];
	return sounds.flatMap((sound): HeardSound[] => {
		const at = position(sound.at);
		if (sound.kind !== 'touch') return [{ kind: sound.kind, at }];
		const same = touches.find(({ middle }) => Math.hypot(middle.x - sound.at.x, middle.y - sound.at.y) < 1);
		if (same != null) {
			same.heard.cards++;
			same.heard.pace = Math.max(same.heard.pace, sound.pace);
			return [];
		}
		const heard: HeardTouch = { kind: 'touch', from: position(sound.from), at, pace: sound.pace, cards: 1 };
		touches.push({ middle: sound.at, heard });
		return [heard];
	});
}

function reach({ distance }: Position): number {
	return EAR / Math.hypot(EAR, distance);
}

function fillPaper(channels: Float32Array[], rate: number): void {
	const bands = OCTAVES.map(frequency => ({ follow: 1 - Math.exp(-2 * Math.PI * frequency / rate), weight: (frequency / OCTAVES[0]) ** -SLOPE }));
	const states = channels.map(() => bands.map(() => 0));
	let energy = 0;
	for (let index = 0; index < channels[0].length; index++) {
		const middle = 2 * Math.random() - 1;
		const side = SPREAD * (2 * Math.random() - 1);
		for (const [channel, samples] of channels.entries()) {
			const white = channel === 0 ? middle + side : middle - side;
			for (const [band, { follow, weight }] of bands.entries()) {
				states[channel][band] += follow * (white - states[channel][band]);
				samples[index] += weight * states[channel][band];
			}
			energy += samples[index] ** 2;
		}
	}
	const level = Math.sqrt(energy / channels.length / channels[0].length);
	for (const samples of channels) for (let index = 0; index < samples.length; index++) samples[index] /= level;
}

function fillHall(channels: Float32Array[], rate: number): void {
	const follow = 1 - Math.exp(-2 * Math.PI * HALL.bright / rate);
	for (const samples of channels) {
		let state = 0;
		let energy = 0;
		for (let index = 0; index < samples.length; index++) {
			state += follow * (2 * Math.random() - 1 - state);
			samples[index] = state * Math.exp(-index / rate / HALL.decay);
			energy += samples[index] ** 2;
		}
		const level = Math.sqrt(energy);
		for (let index = 0; index < samples.length; index++) samples[index] /= level;
	}
}

export class Speaker {
	private readonly context = new AudioContext();
	private readonly volume = this.context.createGain();
	private readonly paper = this.context.createBuffer(2, this.context.sampleRate, this.context.sampleRate);
	private readonly hall = new GainNode(this.context, { gain: HALL.gain, channelCount: 1, channelCountMode: 'explicit' });

	constructor() {
		fillPaper([this.paper.getChannelData(0), this.paper.getChannelData(1)], this.context.sampleRate);
		const echoes = this.context.createBuffer(2, this.context.sampleRate, this.context.sampleRate);
		fillHall([echoes.getChannelData(0), echoes.getChannelData(1)], this.context.sampleRate);
		this.hall.connect(new ConvolverNode(this.context, { buffer: echoes, disableNormalization: true })).connect(this.volume);
		this.volume.connect(this.context.destination);
	}

	public async wake(): Promise<void> {
		if (this.context.state !== 'running') await this.context.resume();
	}

	public async close(): Promise<void> {
		await this.context.close();
	}

	public play(sounds: HeardSound[], volume: number): void {
		if (this.context.state !== 'running') return;
		this.volume.gain.value = volume;
		for (const sound of sounds) this.voice(sound);
	}

	private voice(sound: HeardSound): void {
		if (sound.kind === 'touch') {
			const strength = sound.pace / (sound.pace + BRISK) * reach(sound.at);
			this.strike(this.place(sound.at, sound.from), { strength, gain: strength * LOUDNESS, cards: sound.cards });
			return;
		}
		const to = this.place(sound.at);
		if (sound.kind === 'press') {
			this.strike(to, { strength: 1 / 4, gain: LOUDNESS / 4 });
			return;
		}
		if (sound.kind === 'knock') {
			this.knock(to, WOOD.gain * reach(sound.at));
			return;
		}
		if (sound.kind === 'call') this.strike(to, { strength: 1, gain: LOUDNESS / 2 });
		const { steps, pause, gain } = TUNES[sound.kind];
		for (const [index, step] of steps.entries()) this.chime(to, TONIC * 2 ** (step / 12), gain, index * pause);
	}

	private place(at: Position, from: Position = at): AudioNode {
		const panner = this.context.createStereoPanner();
		const start = this.context.currentTime;
		panner.pan.setValueAtTime(from.pan, start);
		panner.pan.linearRampToValueAtTime(at.pan, start + RUSTLE.decay);
		panner.connect(this.volume);
		panner.connect(this.hall);
		return panner;
	}

	private envelope(source: AudioNode, to: AudioNode, hits: { time: number; gain: number }[], decay: number): void {
		const envelope = this.context.createGain();
		envelope.gain.setValueAtTime(0, this.context.currentTime);
		for (const { time, gain } of hits) {
			envelope.gain.setTargetAtTime(gain, time, ATTACK);
			envelope.gain.setTargetAtTime(0, time + 2 * ATTACK, decay);
		}
		source.connect(envelope).connect(to);
	}

	private filter(type: BiquadFilterType, frequency: number, Q: number, gain: number, to: AudioNode): AudioNode {
		const filter = new BiquadFilterNode(this.context, { type, frequency, Q });
		filter.connect(new GainNode(this.context, { gain })).connect(to);
		return filter;
	}

	private strike(to: AudioNode, { strength, gain, cards = 1 }: Strike): void {
		const start = this.context.currentTime;
		const level = gain * Math.sqrt(cards);
		const span = SPAN * Math.cbrt(cards);
		const hits = [{ time: start, gain: 1 }];
		for (let time = start; (time -= GAP * Math.log(1 - Math.random())) < start + span;) hits.push({ time, gain: Math.random() });

		const source = new AudioBufferSourceNode(this.context, { buffer: this.paper, loop: true });
		source.start(start, Math.random() * this.paper.duration);
		source.stop(start + span + SILENCE * RUSTLE.decay);

		const out = this.filter('lowpass', BRIGHT * strength, 0, level, to);
		const contact = this.context.createGain();
		this.envelope(source, contact, hits, CONTACT);
		contact.connect(out);
		for (const resonance of RESONANCES) contact.connect(this.filter('bandpass', resonance.frequency, SHARPNESS, resonance.gain, out));
		this.envelope(source, this.filter('lowpass', THUD.frequency, 0, THUD.gain, out), hits, THUD.decay);
		this.envelope(source, out, [{ time: start, gain: RUSTLE.gain }], RUSTLE.decay);
	}

	private ring(to: AudioNode, time: number, { frequency, gain, decay }: { frequency: number; gain: number; decay: number }): void {
		const source = new OscillatorNode(this.context, { type: 'sine', frequency });
		source.start(time);
		source.stop(time + SILENCE * decay);
		this.envelope(source, to, [{ time, gain }], decay);
	}

	private chime(to: AudioNode, frequency: number, gain: number, delay: number): void {
		const time = this.context.currentTime + delay;
		for (const partial of BAR) this.ring(to, time, { frequency: frequency * partial, gain: gain / partial, decay: RING / partial });
	}

	private knock(to: AudioNode, gain: number): void {
		const time = this.context.currentTime;
		const out = new GainNode(this.context, { gain });
		out.connect(to);
		for (const mode of WOOD.modes) {
			for (const split of [mode.frequency, mode.frequency * WOOD.grain]) this.ring(out, time, { frequency: split, gain: mode.gain, decay: WOOD.quality / (Math.PI * split) });
		}
		const { click } = WOOD;
		const source = new AudioBufferSourceNode(this.context, { buffer: this.paper, loop: true });
		source.start(time, Math.random() * this.paper.duration);
		source.stop(time + SILENCE * click.decay);
		this.envelope(source, this.filter('bandpass', click.frequency, click.broad, click.gain, out), [{ time, gain: 1 }], click.decay);
	}
}
