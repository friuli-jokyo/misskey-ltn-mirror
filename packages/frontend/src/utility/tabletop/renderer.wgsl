/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const UNIT: f32 = 1.0 / 64.0;
const INDEX_HEIGHT: f32 = 28.0 * UNIT;
const INDEX_PADDING: f32 = 4.0 * UNIT;
const GLYPH_HEIGHT: f32 = 20.0 * UNIT;
const INDEX_SUIT: f32 = 20.0 * UNIT;
const CORNER: f32 = 8.0 * UNIT;
const BACK_INSET: f32 = 4.0 * UNIT;
const LATTICE: f32 = 8.0 * UNIT;
const LATTICE_LINE: f32 = UNIT;
const DOT: f32 = 2.0 * UNIT;
const THICK: f32 = 2.0 * UNIT;
const LEAF: f32 = UNIT / 8.0;
const LIFT_HEIGHT: f32 = 16.0 * UNIT;
const SLOT_DEPTH: f32 = 4.0 * UNIT;
const GLYPH_UNITS: f32 = 700.0;
const SUIT_UNITS: f32 = 1000.0;
const SUIT_SHAPES: u32 = 13u;
const EYE: f32 = 8.0;
const LEAN: f32 = 0.75;
const LIGHT_X: f32 = -0.25;
const LIGHT_Y: f32 = -0.625;
const LIGHT_SIZE: f32 = 0.5;
const SHADOW_REACH: f32 = 3.0;
const VIEW_HEIGHT: f32 = 32.0;
const AMBIENT: f32 = 0.625;
const BOUNCE: f32 = 0.375;
const PAPER: vec3f = vec3f(1.0, 0.9921875, 0.96875) * 0.96875;
const SHEEN: f32 = 0.125;
const INK_SHEEN: f32 = 0.25;
const ROUGHNESS: f32 = 0.1875;
const LATTICE_LIGHT: f32 = 0.25;
const FIBRE: f32 = 0.0625;
const GRID: u32 = 1u;
const RULED: u32 = 2u;
const DOTTED: u32 = 3u;
const BACK: u32 = 0u;
const SLOT: u32 = 14u;
const SHADOW: u32 = 15u;
const RAISED_CONTACT: f32 = 4.0;
const DISC: u32 = 1u;
const BELTS: u32 = 2u;
const ROLLER: f32 = UNIT;
const BELT_MARGIN: f32 = 4.0 * UNIT;
const BLANK_SEAM: f32 = 0.25;
const PAPER_GROUND: f32 = 0.0;
const PORTRAIT: f32 = 2.0;
const BELT: f32 = 3.0;

struct Trail {
	span: vec2f,
	heading: vec2f,
	sharpness: f32,
}

fn hyp(x: f32, y: f32) -> f32 {
	return sqrt(x * x + y * y);
}

fn round_box(x: f32, y: f32, hw: f32, hh: f32, extent: f32) -> f32 {
	let qx = abs(x) - hw + extent;
	let qy = abs(y) - hh + extent;
	let ax = max(qx, 0.0);
	let ay = max(qy, 0.0);
	let norm = pow(ax * ax * ax + ay * ay * ay, 1.0 / 3.0);
	let slope = select(1.0, hyp(ax * ax, ay * ay) / max(norm * norm, 0.00000095367431640625), norm > 0.0009765625);
	return (norm + min(max(qx, qy), 0.0) - extent) / slope;
}

fn axis(word: u32, shift: u32) -> f32 {
	return (f32((word >> shift) & 65535u) - 1024.0) / 16.0;
}

fn crossing(above: f32, b: f32, below: f32) -> f32 {
	let k = above - b;
	return above / (k + sqrt(max(k * k - (above - 2.0 * b + below) * above, 0.0)));
}

fn along(a: f32, b: f32, c: f32, t: f32) -> f32 {
	return ((a - 2.0 * b + c) * t - 2.0 * (a - b)) * t + a;
}

fn aligned(v: vec2f, trail: Trail) -> vec2f {
	return vec2f(dot(v, trail.heading) * trail.sharpness, trail.heading.x * v.y - trail.heading.y * v.x);
}

fn met(at: f32, heading: f32) -> vec2f {
	return vec2f(heading * clamp(at + 0.5, 0.0, 1.0), 1.0 - 2.0 * abs(at));
}

fn gathered(sum: vec2f, next: vec2f) -> vec2f {
	return vec2f(sum.x + next.x, max(sum.y, next.y));
}

fn passed(sum: vec2f, a: vec2f, b: vec2f, c: vec2f) -> vec2f {
	let heading = select(-1.0, 1.0, a.y > 0.0);
	if ((a.y > 0.0) != (c.y > 0.0)) {
		let above = select(c, a, a.y > 0.0);
		let below = select(a, c, a.y > 0.0);
		return gathered(sum, met(along(above.x, b.x, below.x, crossing(above.y, b.y, below.y)), heading));
	}
	let k = a.y - b.y;
	let inside = k * k - (a.y - 2.0 * b.y + c.y) * a.y;
	if ((a.y > 0.0) == (b.y > 0.0) || inside <= 0.0) {
		return sum;
	}
	let root = heading * sqrt(inside);
	let entry = met(along(a.x, b.x, c.x, a.y / (k + root)), heading);
	return gathered(gathered(sum, entry), met(along(c.x, b.x, a.x, c.y / (c.y - b.y + root)), -heading));
}

fn fill(x: f32, y: f32, scale: vec2f, trail: Trail, shape: u32) -> f32 {
	var across = vec2f(0.0);
	var down = vec2f(0.0);
	for (var i = RANGES[shape]; i < RANGES[shape + 1u]; i++) {
		let a = aligned(vec2f(axis(CURVES[i * 3u], 16u) - x, axis(CURVES[i * 3u], 0u) - y) * scale, trail);
		let b = aligned(vec2f(axis(CURVES[i * 3u + 1u], 16u) - x, axis(CURVES[i * 3u + 1u], 0u) - y) * scale, trail);
		let c = aligned(vec2f(axis(CURVES[i * 3u + 2u], 16u) - x, axis(CURVES[i * 3u + 2u], 0u) - y) * scale, trail);
		across = passed(across, a, b, c);
		down = passed(down, a.yx, b.yx, c.yx);
	}
	let ahead = across.y + 1.0 - trail.sharpness;
	let beside = down.y * trail.sharpness;
	let near = ahead + beside;
	let mixed = (abs(across.x) * ahead + abs(down.x) * beside) / max(near, 0.0001220703125);
	return clamp(select(abs(across.x), mixed, near > 0.0001220703125), 0.0, 1.0);
}

fn outline(x: f32, y: f32, h: f32) -> f32 {
	return round_box(x - 0.5, y - 0.5 * h, 0.5, 0.5 * h, CORNER);
}

fn coverage(d: f32, px: f32) -> f32 {
	return clamp(0.5 - d / px, 0.0, 1.0);
}

fn trail_along(span: vec2f, px: vec2f) -> Trail {
	let stretched = span / px;
	let far = hyp(stretched.x, stretched.y);
	return Trail(span, select(vec2f(1.0, 0.0), stretched / max(far, 0.0009765625), far > 0.0009765625), 1.0 / hyp(far, 1.0));
}

fn share(from_middle: vec2f, extent: vec2f, corner: f32, span: vec2f, px: f32) -> f32 {
	let slope = select(span, vec2f(0.0000152587890625), abs(span) < vec2f(0.0000152587890625));
	let reach = extent + 0.5 * px;
	let a = (-reach - from_middle) / slope;
	let b = (reach - from_middle) / slope;
	let enter = max(max(min(a.x, b.x), min(a.y, b.y)), -0.5);
	let leave = min(min(max(a.x, b.x), max(a.y, b.y)), 0.5);
	let at = from_middle + 0.5 * (enter + leave) * span;
	return max(leave - enter, 0.0) * coverage(round_box(at.x, at.y, extent.x, extent.y, corner), px);
}

fn lit(nx: f32, ny: f32, nz: f32) -> f32 {
	return AMBIENT * mix(BOUNCE, 1.0, 0.5 + 0.5 * nz) + (1.0 - AMBIENT) * max(nx * LIGHT_X + ny * LIGHT_Y + nz, 0.0);
}

fn smoothed(t: f32) -> f32 {
	return t * t * (3.0 - 2.0 * t);
}

fn rotated(v: vec2f, turn: vec2f) -> vec2f {
	return vec2f(v.x * turn.x - v.y * turn.y, v.x * turn.y + v.y * turn.x);
}

fn is_bent(bow: vec3f) -> bool {
	return dot(bow, bow) > 0.0;
}

fn raised(at: vec2f, bow: vec3f) -> f32 {
	return 0.5 * dot(bow.xy, at * at) + bow.z * at.x * at.y;
}

fn incline(at: vec2f, bow: vec3f) -> vec2f {
	return bow.xy * at + bow.z * at.yx;
}

fn highest(size: vec2f, bow: vec3f, bowed: vec2f) -> f32 {
	return raised(0.5 * size + abs(bowed), abs(bow));
}

fn unrolled(p: vec2f, extent: vec2f, tilt: vec2f, bow: vec3f, bowed: vec2f) -> vec2f {
	if (!is_bent(bow)) {
		return p;
	}
	return p + raised(clamp(p, -extent, extent) + bowed, bow) * sin(tilt) / foreshortening(tilt);
}

fn facing(at: vec2f, extent: vec2f) -> vec2f {
	let past = abs(at) - extent + CORNER;
	let near = max(past, vec2f(0.0));
	let pull = near * near;
	let long = hyp(pull.x, pull.y);
	return select(vec2f(-1.0), vec2f(1.0), at > vec2f(0.0)) * select(select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), past.x > past.y), pull / max(long, 0.00000095367431640625), long > 0.00000095367431640625);
}

fn softness(across: vec2f, bending: vec2f, tilt: vec2f) -> f32 {
	let squash = foreshortening(tilt);
	let steep = (across + bending * dot(across, sin(tilt) / squash)) / squash;
	return hyp(steep.x, steep.y);
}

fn lift_height(lift: f32) -> f32 {
	return max(lift, 0.0) * LIFT_HEIGHT;
}

fn blocked(away: f32, height: f32) -> f32 {
	return 0.5 - 0.5 * away / hyp(away, max(height, 0.0001220703125));
}

fn fading(away: f32, height: f32) -> f32 {
	let gone = clamp(away / (SHADOW_REACH * height), 0.0, 1.0);
	return (1.0 - gone * gone) * (1.0 - gone * gone);
}

fn visible(away: f32, height: f32, px: f32) -> f32 {
	return smoothed(clamp(0.5 + away / max(LIGHT_SIZE * height, px), 0.0, 1.0));
}

fn shared_width(from_a: f32, to_a: f32, from_b: f32, to_b: f32) -> f32 {
	return max(min(to_a, to_b) - max(from_a, from_b), 0.0);
}

fn shadow(x: f32, y: f32, w: f32, h: f32, thick: f32, lift: f32, tilt_x: f32, tilt_y: f32, angle: f32, bow: vec3f, bowed: vec2f, ground: f32, span: vec2f, px: f32) -> f32 {
	let kx = max(cos(tilt_x), UNIT);
	let ky = max(cos(tilt_y), UNIT);
	let gx = sin(tilt_x);
	let gy = sin(tilt_y);
	let extent = 0.5 * vec2f(w, h);
	let middle = max(thick - ground, 0.25 * THICK) + lift_height(lift) + 0.5 * w * abs(gx) + 0.5 * h * abs(gy);
	let corner = min(CORNER, 0.5 * min(w * kx, h * ky));
	let lx = LIGHT_X * cos(angle) + LIGHT_Y * sin(angle);
	let ly = LIGHT_Y * cos(angle) - LIGHT_X * sin(angle);
	let size = max(LIGHT_SIZE, px / middle);
	let wide = vec2f(hyp(size, span.x / middle), hyp(size, span.y / middle));
	var offset = vec2f(x, y) - extent;
	var heights = middle + 0.5 * vec4f(-w * gx, w * gx, -h * gy, h * gy);
	if (is_bent(bow)) {
		let struck = clamp(offset + vec2f(lx, ly) * middle, -extent, extent) + bowed;
		let reach = bowed + extent;
		let before = bowed - extent;
		heights += vec4f(raised(vec2f(before.x, struck.y), bow), raised(vec2f(reach.x, struck.y), bow), raised(vec2f(struck.x, before.y), bow), raised(vec2f(struck.x, reach.y), bow));
		offset += raised(struck, bow) * vec2f(gx, gy);
	}
	let cx = offset.x;
	let cy = offset.y;
	let left = (-0.5 * w * kx - cx) / max(heights.x, UNIT);
	let right = (0.5 * w * kx - cx) / max(heights.y, UNIT);
	let upper = (-0.5 * h * ky - cy) / max(heights.z, UNIT);
	let lower = (0.5 * h * ky - cy) / max(heights.w, UNIT);
	let from_x = min(left, right);
	let to_x = max(left, right);
	let from_y = min(upper, lower);
	let to_y = max(upper, lower);
	let lit_share = shared_width(from_x, to_x, lx - 0.5 * wide.x, lx + 0.5 * wide.x) * shared_width(from_y, to_y, ly - 0.5 * wide.y, ly + 0.5 * wide.y) / (wide.x * wide.y);
	let half_x = 0.5 * (to_x - from_x);
	let half_y = 0.5 * (to_y - from_y);
	let rounded = round_box(lx - 0.5 * (from_x + to_x), ly - 0.5 * (from_y + to_y), half_x, half_y, min(CORNER / middle, min(half_x, half_y)));
	let covered = min(lit_share, coverage(rounded, max(wide.x, wide.y)));
	let direct = 1.0 - smoothed(covered);
	let away = round_box(cx, cy, 0.5 * w * kx, 0.5 * h * ky, corner);
	return 1.0 - AMBIENT * (1.0 - blocked(away, hyp(middle, 0.5 * hyp(span.x, span.y))) * fading(away, middle) * kx * ky) - (1.0 - AMBIENT) * direct;
}

fn recess(away: f32, thrown: f32, height: f32, px: f32) -> f32 {
	return 1.0 - AMBIENT * (1.0 - blocked(-away, height)) - (1.0 - AMBIENT) * visible(-thrown, height, px);
}

fn swept(from_middle: vec2f, extent: vec2f, edge: vec2f, span: vec2f, px: f32) -> f32 {
	return max(max(share(from_middle - 0.25 * edge, extent, CORNER, span, px), share(from_middle - 0.5 * edge, extent, CORNER, span, px)), max(share(from_middle - 0.75 * edge, extent, CORNER, span, px), share(from_middle - edge, extent, CORNER, span, px)));
}

fn leaves(x: f32, y: f32, h: f32, dx: f32, dy: f32, stack: f32, px: f32) -> f32 {
	let deep = hyp(dx, dy);
	let sheet = deep / stack;
	let across = clamp(outline(x, y, h), 0.0, deep) / sheet;
	let seam = abs(across - floor(across + 0.5)) * sheet;
	return 1.0 - clamp(sheet / px - 1.0, 0.0, 1.0) * step(1.5, stack) * blocked(seam, 0.5 * sheet);
}

fn gloss(nx: f32, ny: f32, nz: f32, u: f32, v: f32) -> f32 {
	let dx = nx / nz - 0.5 * (LIGHT_X - u / VIEW_HEIGHT - u * scene.card_width / lamp_height());
	let dy = ny / nz - 0.5 * (LIGHT_Y - v / VIEW_HEIGHT - v * scene.card_width / lamp_height());
	return SHEEN * exp(-(dx * dx + dy * dy) / (ROUGHNESS * ROUGHNESS));
}

fn lattice_strength(px: f32) -> f32 {
	return clamp(0.5 * LATTICE / px, 0.0, 1.0);
}

fn ruling(v: f32) -> f32 {
	let nearest = floor(v / LATTICE + 0.5);
	return nearest * LATTICE_LINE + clamp(v - nearest * LATTICE, -0.5 * LATTICE_LINE, 0.5 * LATTICE_LINE);
}

fn line(v: f32, span: f32, px: f32) -> f32 {
	let away = abs(v / LATTICE - floor(v / LATTICE + 0.5)) * LATTICE;
	let sharp = clamp(0.5 + (0.5 * LATTICE_LINE - away) / px, 0.0, 1.0) * lattice_strength(px);
	let reach = max(abs(span), px);
	return mix(sharp, (ruling(v + 0.5 * reach) - ruling(v - 0.5 * reach)) / reach, clamp(reach / px - 1.0, 0.0, 1.0));
}

fn dots(at: vec2f, span: vec2f, px: f32) -> f32 {
	let across = (fract(at.x / LATTICE) - 0.5) * LATTICE;
	let down = (fract(at.y / LATTICE) - 0.5) * LATTICE;
	let sharp = coverage(hyp(across, down) - DOT, px) * lattice_strength(px);
	return mix(sharp, 3.140625 * DOT * DOT / (LATTICE * LATTICE), clamp(2.0 * hyp(span.x, span.y) / LATTICE, 0.0, 1.0));
}

fn weave(at: vec2f, span: vec2f, px: f32, pattern: u32) -> f32 {
	let inner = at - BACK_INSET;
	let falling = line(inner.x + inner.y, span.x + span.y, px);
	let grid = max(line(inner.x, span.x, px), line(inner.y, span.y, px));
	let plain = select(max(falling, line(at.x - at.y, span.x - span.y, px)), grid, pattern == GRID);
	let ruled = select(plain, falling, pattern == RULED);
	return 1.0 + LATTICE_LIGHT * select(ruled, dots(inner, span, px), pattern == DOTTED);
}

fn grain(x: f32, y: f32) -> f32 {
	var n = u32(x) * 1664525u + u32(y) * 22695477u;
	n = (n ^ (n >> 15u)) * 1103515245u;
	return f32((n >> 16u) & 255u) / 256.0;
}

fn cloud(x: f32, y: f32) -> f32 {
	let left = floor(x);
	let top = floor(y);
	let across = smoothed(x - left);
	let down = smoothed(y - top);
	return mix(mix(grain(left, top), grain(left + 1.0, top), across), mix(grain(left, top + 1.0), grain(left + 1.0, top + 1.0), across), down);
}

fn felt(x: f32, y: f32) -> f32 {
	let u = x / (scene.card_width * UNIT);
	let v = y / (scene.card_width * UNIT);
	return 1.0 + 1.5 * FIBRE * (cloud(u, v) + cloud(0.5 * u + 4099.0, 0.5 * v) - 1.0);
}

fn lamp_place() -> vec2f {
	return vec2f(LIGHT_X, LIGHT_Y) * lamp_height();
}

fn lamp_height() -> f32 {
	return max(scene.viewport.x, scene.viewport.y);
}

fn squared(v: vec2f) -> f32 {
	return dot(v, v);
}

fn lamp_light(at: vec2f) -> f32 {
	let height = lamp_height();
	let foot = lamp_place();
	let part = sqrt((height * height + squared(foot)) / (height * height + squared(at - foot)));
	return AMBIENT + (1.0 - AMBIENT) * part * sqrt(part);
}

fn table_light(position: vec2f) -> f32 {
	return felt(position.x, position.y) * lamp_light(position - 0.5 * scene.viewport);
}

fn dither(x: f32, y: f32) -> f32 {
	return (grain(x, y) - grain(x + 4099.0, y + 5003.0)) / 255.0;
}

struct Label {
	@location(0) rect: vec4f,
	@location(1) origin: vec4f,
	@location(2) color: vec4f,
	@location(3) opening: vec4f,
}

struct LabelVarying {
	@builtin(position) position: vec4f,
	@location(0) texel: vec2f,
	@location(1) @interpolate(flat) color: vec4f,
	@location(2) @interpolate(flat) ground: f32,
	@location(3) @interpolate(flat) depth: f32,
	@location(4) @interpolate(flat) opening: vec4f,
	@location(5) @interpolate(flat) rows: vec2f,
}

struct Card {
	@location(0) rect: vec4f,
	@location(1) face: vec2u,
	@location(2) color: vec4f,
	@location(3) pose: vec4f,
	@location(4) stack: f32,
	@location(5) under: vec4f,
	@location(6) start: vec4f,
	@location(7) shift: vec2f,
	@location(8) bow: vec3f,
	@location(9) bowed: vec2f,
}

struct CardVarying {
	@builtin(position) position: vec4f,
	@location(0) uv: vec2f,
	@location(1) @interpolate(flat) size: vec2f,
	@location(2) @interpolate(flat) face: vec2u,
	@location(3) @interpolate(flat) color: vec4f,
	@location(4) @interpolate(flat) pose: vec4f,
	@location(5) @interpolate(flat) layer: u32,
	@location(6) @interpolate(flat) edge: vec2f,
	@location(7) @interpolate(flat) stack: f32,
	@location(8) @interpolate(flat) under: vec4f,
	@location(9) span: vec2f,
	@location(10) @interpolate(flat) bow: vec3f,
	@location(11) @interpolate(flat) bowed: vec2f,
}

struct Scene {
	viewport: vec2f,
	card_width: f32,
	color: vec4f,
}

@group(0) @binding(0) var<uniform> scene: Scene;

fn thickness(stack: f32) -> f32 {
	return THICK + (stack - 1.0) * LEAF;
}

fn foreshortening(tilt: vec2f) -> vec2f {
	return max(cos(tilt), vec2f(2.0 * UNIT));
}

fn quad_corner(index: u32) -> vec2f {
	return vec2f(f32((38u >> index) & 1u), f32((52u >> index) & 1u));
}

fn clip_position(place: vec2f, depth: f32) -> vec4f {
	return vec4f(place.x / scene.viewport.x * 2.0 - depth, depth - place.y / scene.viewport.y * 2.0, 0.0, depth);
}

@vertex
fn canvas_vertex(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
	return vec4f(f32(index & 1u) * 4.0 - 1.0, f32(index >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

@fragment
fn table_fragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
	return vec4f(scene.color.rgb * table_light(position.xy), 1.0);
}

struct Panel {
	@location(0) rect: vec4f,
	@location(1) fill: vec4f,
	@location(2) edge: vec4f,
	@location(3) shape: vec4f,
	@location(4) form: u32,
}

struct PanelVarying {
	@builtin(position) position: vec4f,
	@location(0) local: vec2f,
	@location(1) @interpolate(flat) extent: vec2f,
	@location(2) @interpolate(flat) fill: vec4f,
	@location(3) @interpolate(flat) edge: vec4f,
	@location(4) @interpolate(flat) shape: vec4f,
	@location(5) @interpolate(flat) form: u32,
}

@vertex
fn panel_vertex(@builtin(vertex_index) index: u32, panel: Panel) -> PanelVarying {
	let corner = quad_corner(index) * 2.0 - 1.0;
	let local = corner * (panel.rect.zw * 0.5 + max(1.0, -(SHADOW_REACH + LEAN) * panel.shape.z));
	let place = panel.rect.xy + panel.rect.zw * 0.5 + local;
	var out: PanelVarying;
	out.position = clip_position(place, 1.0);
	out.local = local;
	out.extent = panel.rect.zw * 0.5;
	out.fill = panel.fill;
	out.edge = panel.edge;
	out.shape = panel.shape;
	out.form = panel.form;
	return out;
}

fn beyond(at: vec2f, extent: vec2f, radius: f32, form: u32) -> f32 {
	if (form == DISC) {
		return length(at) - radius;
	}
	return round_box(at.x, at.y, extent.x, extent.y, radius);
}

fn outward(at: vec2f, extent: vec2f, radius: f32, form: u32) -> vec2f {
	if (form == DISC) {
		return at / max(length(at), 0.0009765625);
	}
	let q = abs(at) - extent + radius;
	let bent = max(q, vec2f(0.0));
	let straight = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), q.x > q.y);
	return select(straight, bent * bent / max(length(bent * bent), 0.00000095367431640625), min(q.x, q.y) > 0.0) * sign(at);
}

fn belt(at: vec2f, extent: vec2f, depth: f32) -> vec2f {
	let roller = ROLLER * scene.card_width;
	let radius = 0.5 * extent.y;
	let turned = clamp((abs(at.y) - extent.y) / roller + 1.0, 0.0, 1.0);
	let away = round_box(at.x, at.y, extent.x, extent.y, radius);
	let thrown = round_box(at.x + LIGHT_X * depth, at.y + LIGHT_Y * depth, extent.x, extent.y, radius);
	return vec2f(lit(0.0, sign(at.y) * turned, sqrt(1.0 - turned * turned)) * (1.0 - recess(away, thrown, depth, 1.0)), clamp(0.5 - away, 0.0, 1.0));
}

fn standing_shadow(foot: f32, thrown: f32, height: f32) -> f32 {
	return 1.0 - AMBIENT * (1.0 - blocked(foot, height) * fading(foot, height)) - (1.0 - AMBIENT) * visible(thrown, height, 1.0);
}

fn over(upper: vec4f, lower: vec4f) -> vec4f {
	return upper + lower * (1.0 - upper.a);
}

@fragment
fn panel_fragment(in: PanelVarying) -> @location(0) vec4f {
	let radius = in.shape.x;
	let border = in.shape.y;
	let depth = in.shape.z;
	let bevel = in.shape.w;
	if (in.form == BELTS) {
		let seen = belt(in.local, in.extent, depth);
		let from_right = in.extent.x - in.local.x - BELT_MARGIN * 2.0 * in.extent.y;
		let nearest = round(from_right / border);
		let seam = abs(from_right - nearest * border);
		let gap = clamp(0.5 * scene.card_width * UNIT + 0.5 - seam, 0.0, 1.0) * (1.0 - AMBIENT) * step(0.5, nearest) * mix(BLANK_SEAM, 1.0, clamp(radius - nearest, 0.0, 1.0));
		return vec4f(in.fill.rgb * seen.x * (1.0 - gap) * lamp_light(in.position.xy - 0.5 * scene.viewport), 1.0) * seen.y;
	}
	let away = beyond(in.local, in.extent, radius, in.form);
	let line = in.edge.a * clamp(away + border + 0.5, 0.0, 1.0);
	let inside = clamp(0.5 - away, 0.0, 1.0);
	if (bevel > 0.0) {
		let paint = mix(in.fill.rgb, in.edge.rgb, line);
		let turned = clamp(1.0 + away / bevel, 0.0, 1.0);
		let across = outward(in.local, in.extent, radius, in.form) * turned;
		let nz = sqrt(1.0 - turned * turned);
		let at = (in.position.xy - 0.5 * scene.viewport) / scene.card_width;
		let face = min(paint * lit(across.x, across.y, nz) + gloss(across.x, across.y, max(nz, 0.0078125), at.x, at.y), vec3f(1.0));
		let top = vec4f(face, 1.0) * inside;
		if (depth >= 0.0) {
			return top * in.fill.a;
		}
		let foot = in.local + vec2f(0.0, LEAN * depth);
		let below = beyond(foot, in.extent, radius, in.form);
		let thrown = beyond(foot - vec2f(LIGHT_X, LIGHT_Y) * depth, in.extent, radius, in.form);
		let side = vec4f(paint * lit(0.0, 1.0, 0.0), 1.0) * clamp(0.5 - below, 0.0, 1.0);
		return over(top, over(side, vec4f(0.0, 0.0, 0.0, standing_shadow(below, thrown, -depth)))) * in.fill.a;
	}
	let thrown = beyond(in.local + vec2f(LIGHT_X, LIGHT_Y) * depth, in.extent, radius, in.form);
	let deep = recess(away, thrown, depth, 1.0) * step(0.0009765625, depth);
	let body = vec4f(in.fill.rgb * in.fill.a, in.fill.a) * (1.0 - deep) + vec4f(0.0, 0.0, 0.0, deep);
	let painted = (body * (1.0 - line) + vec4f(in.edge.rgb * line, line)) * inside;
	if (max(painted.r, painted.g) <= 0.0) {
		return painted;
	}
	return vec4f(painted.rgb * table_light(in.position.xy), painted.a);
}

@group(1) @binding(0) var atlas: texture_2d<f32>;

@vertex
fn label_vertex(@builtin(vertex_index) index: u32, label: Label) -> LabelVarying {
	let corner = quad_corner(index);
	let place = label.rect.xy + corner * label.rect.zw;
	var out: LabelVarying;
	out.position = clip_position(place, 1.0);
	out.texel = label.origin.xy + corner * label.rect.zw;
	out.color = label.color;
	out.ground = label.origin.z;
	out.depth = label.origin.w;
	out.opening = label.opening;
	out.rows = vec2f(label.origin.y, label.origin.y + label.rect.w - 1.0);
	return out;
}

fn printed(at: vec2f, rows: vec2f) -> f32 {
	let row = floor(at.y - 0.5);
	let near = textureLoad(atlas, vec2i(vec2f(at.x, clamp(row, rows.x, rows.y))), 0).a;
	let far = textureLoad(atlas, vec2i(vec2f(at.x, clamp(row + 1.0, rows.x, rows.y))), 0).a;
	return mix(near, far, at.y - 0.5 - row);
}

@fragment
fn label_fragment(in: LabelVarying) -> @location(0) vec4f {
	if (in.ground == BELT) {
		let extent = 0.5 * in.opening.zw;
		let at = in.position.xy - in.opening.xy - extent;
		let seen = belt(at, extent, in.depth);
		let print = in.color * printed(in.texel, in.rows) * seen.y;
		return vec4f(print.rgb * seen.x * lamp_light(in.position.xy - 0.5 * scene.viewport), print.a);
	}
	let texel = textureLoad(atlas, vec2i(in.texel), 0);
	if (in.ground == PORTRAIT) {
		return texel * in.color;
	}
	let print = in.color * texel.a;
	if (in.ground == PAPER_GROUND) {
		return print;
	}
	return vec4f(print.rgb * table_light(in.position.xy), print.a);
}

fn placed(p: vec2f, pose: vec4f, squash: vec2f, depth: f32) -> vec2f {
	return rotated(p * squash, vec2f(cos(pose.w), sin(pose.w))) / depth;
}

fn card_depth(p: vec2f, pose: vec4f) -> f32 {
	return 1.0 - (lift_height(pose.x) + dot(p, sin(pose.yz))) / EYE;
}

fn trail_span(p: vec2f, card: Card, solid: bool) -> vec2f {
	let shift = card.shift / scene.card_width;
	let back = vec2f(cos(card.pose.w), -sin(card.pose.w));
	if (!solid) {
		return rotated(shift + placed(p, card.pose, vec2f(1.0), 1.0) - placed(p, card.start, vec2f(1.0), 1.0), back);
	}
	let squash = foreshortening(card.pose.yz);
	let depth = card_depth(p, card.pose);
	let moved = shift + placed(p, card.pose, squash, depth) - placed(p, card.start, foreshortening(card.start.yz), card_depth(p, card.start));
	return rotated(moved, back) * depth / squash;
}

@vertex
fn card_vertex(@builtin(vertex_index) index: u32, card: Card) -> CardVarying {
	let layer = index / 6u;
	let step = index % 6u;
	let corner = quad_corner(step);
	let card_width = scene.card_width;
	let w = card.rect.z / card_width;
	let h = card.rect.w / card_width;
	let thick = thickness(card.stack);
	let squash = foreshortening(card.pose.yz);
	var edge = LEAN * thick * vec2f(sin(card.pose.w), cos(card.pose.w));
	if (layer == 1u) {
		edge = (edge + thick * sin(card.pose.yz)) / squash;
	}
	let bent = highest(vec2f(w, h), card.bow, card.bowed);
	let on_raised = layer == 0u && card.under.z > 1.0;
	let height = thick + bent + select(lift_height(card.pose.x), 0.0, on_raised) + abs(sin(card.pose.y)) + h * abs(sin(card.pose.z));
	let margin = select(2.0 / (card_width * squash), vec2f(SHADOW_REACH * height), layer == 0u) + abs(edge) + bent * abs(sin(card.pose.yz)) / select(squash, vec2f(1.0), layer == 0u);
	let near = (corner - 0.5) * vec2f(w, h) + (corner * 2.0 - 1.0) * margin;
	let p = near + (corner - 0.5) * abs(trail_span(near, card, layer == 1u));
	let turn = vec2f(cos(card.pose.w), sin(card.pose.w));
	var q = p;
	var depth = 1.0;
	if (layer == 1u) {
		q = p * squash;
		depth = card_depth(near, card.pose);
	}
	if (on_raised) {
		depth = 1.0 - lift_height(card.pose.x) / EYE;
	}
	let local = rotated(q, turn) * card_width;
	let place = (card.rect.xy + 0.5 * card.rect.zw) * depth + local;
	var out: CardVarying;
	out.position = clip_position(place, depth);
	out.uv = p + vec2f(0.5 * w, 0.5 * h);
	out.size = card.rect.zw;
	out.face = card.face;
	out.color = card.color;
	out.pose = card.pose;
	out.layer = layer;
	out.edge = edge;
	out.stack = card.stack;
	out.under = card.under;
	out.span = trail_span(near, card, layer == 1u);
	out.bow = card.bow;
	out.bowed = card.bowed;
	return out;
}

@group(1) @binding(0) var relief: texture_2d<f32>;

@group(1) @binding(0) var picture: texture_2d<f32>;

@fragment
fn screen_fragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
	let at = floor(position.xy);
	let noise = vec3f(dither(at.x, at.y), dither(at.x + 8209.0, at.y + 1009.0), dither(at.x + 2003.0, at.y + 9001.0));
	return vec4f(textureLoad(picture, vec2i(at), 0).rgb + noise, 1.0);
}

@fragment
fn relief_fragment(in: CardVarying) -> @location(0) vec4f {
	let px = 1.0 / scene.card_width;
	if (in.layer == 0u || outline(in.uv.x, in.uv.y, in.size.y * px) > 0.0) {
		discard;
	}
	let grounded = in.color.a;
	return vec4f(grounded * (THICK * (1.0 + in.under.w) + (in.stack - 1.0) * LEAF), 0.0, 0.0, 1.0);
}

fn thrown_shadow(in: CardVarying, px: f32) -> f32 {
	return shadow(in.uv.x - in.edge.x, in.uv.y - in.edge.y, in.size.x * px, in.size.y * px, thickness(in.stack), in.pose.x, in.pose.y, in.pose.z, in.pose.w, in.bow, in.bowed, textureLoad(relief, vec2i(in.position.xy), 0).r, in.span, px);
}

@fragment
fn shade_fragment(in: CardVarying) -> @location(0) vec4f {
	if (in.layer == 1u) {
		discard;
	}
	return vec4f(thrown_shadow(in, 1.0 / scene.card_width) * in.under.w, 0.0, 0.0, 1.0);
}

@fragment
fn cover_fragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
	return vec4f(0.0, 0.0, 0.0, textureLoad(picture, vec2i(position.xy), 0).r);
}

@fragment
fn card_fragment(in: CardVarying) -> @location(0) vec4f {
	let px = 1.0 / scene.card_width;
	let w = in.size.x * px;
	let h = in.size.y * px;
	let extent = 0.5 * vec2f(w, h);
	let at = (in.position.xy - 0.5 * scene.viewport) / scene.card_width;
	if (in.layer == 0u) {
		let thick = thickness(in.stack);
		let strength = in.under.w;
		let is_card = in.under.z > 0.0;
		if (is_card) {
			let squash = foreshortening(in.pose.yz);
			let level = unrolled((in.uv - extent) / squash, extent, in.pose.yz, in.bow, in.bowed);
			let span = in.span / squash;
			let lean = clamp(in.pose.yz, vec2f(-4.0 * UNIT), vec2f(4.0 * UNIT));
			let contact = shadow(level.x + extent.x, level.y + extent.y, w, h, thick, 0.0, lean.x, lean.y, in.pose.w, vec3f(0.0), vec2f(0.0), 0.0, span, px);
			let slant = select(0.0, in.under.z - RAISED_CONTACT, in.under.z > 1.0);
			let lower = rotated(level - in.under.xy, vec2f(cos(slant), -sin(slant)));
			return vec4f(0.0, 0.0, 0.0, contact * share(lower, extent, CORNER, span, px) * strength);
		}
		return vec4f(0.0, 0.0, 0.0, thrown_shadow(in, px) * strength);
	}
	if (in.face.x == SHADOW) {
		discard;
	}
	let from_middle = unrolled(in.uv - extent, extent, in.pose.yz, in.bow, in.bowed);
	let x = from_middle.x + extent.x;
	let y = from_middle.y + extent.y;
	var bending = vec2f(0.0);
	var rim = px;
	var fine = vec2f(px);
	if (is_bent(in.bow)) {
		bending = incline(clamp(from_middle, -extent, extent) + in.bowed, in.bow);
		rim = px * softness(facing(from_middle, extent), bending, in.pose.yz);
		fine = px * vec2f(softness(vec2f(1.0, 0.0), bending, in.pose.yz), softness(vec2f(0.0, 1.0), bending, in.pose.yz));
	}
	let inside = share(from_middle, extent, CORNER, in.span, rim);
	if (in.face.x == SLOT) {
		let opacity = in.color.a;
		return vec4f(0.0, 0.0, 0.0, opacity * inside * recess(outline(x, y, h), outline(x + LIGHT_X * SLOT_DEPTH, y + LIGHT_Y * SLOT_DEPTH, h), SLOT_DEPTH, px));
	}
	let trail = trail_along(in.span, fine);
	var tint = 0.0;
	var matte = 0.0;
	var paint = in.color.rgb;
	if (in.face.x == BACK) {
		tint = share(from_middle, extent - BACK_INSET, CORNER - BACK_INSET, in.span, rim);
		paint = min(paint * weave(vec2f(x, y), in.span, max(fine.x, fine.y), in.face.y), vec3f(1.0));
	} else if (inside > 0.0) {
		tint = min(ink(vec2f(x, y), h, in.face.x, in.face.y, trail, fine), inside);
		matte = (1.0 - INK_SHEEN) * tint;
	}
	let turn = vec2f(cos(in.pose.w), sin(in.pose.w));
	let unit = 1.0 / hyp(1.0, length(bending));
	let lean = rotated(-sin(in.pose.yz) - bending * cos(in.pose.yz), turn) * unit;
	let nz = (cos(in.pose.y) * cos(in.pose.z) - dot(bending, sin(in.pose.yz))) * unit;
	let face = (PAPER * (inside - tint) + paint * tint) * lit(lean.x, lean.y, nz) + gloss(lean.x, lean.y, max(nz, 0.0078125), at.x, at.y) * (inside - matte);
	let brightness = in.color.a;
	let whole = max(inside, swept(from_middle, extent, in.edge, in.span, rim));
	let outward = rotated(in.edge, turn);
	let far = hyp(outward.x, outward.y);
	let side = PAPER * lit(outward.x / far, outward.y / far, 0.0) * leaves(x, y, h, in.edge.x, in.edge.y, in.stack, px / trail.sharpness);
	return vec4f(min(face + side * (whole - inside), vec3f(whole)) * brightness, whole);
}
