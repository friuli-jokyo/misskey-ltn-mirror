/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const SIGN: u32 = 0u;
const WEDGE: u32 = 1u;
const GAVEL_SHOWN: u32 = 1u;
const BLOCK_SHOWN: u32 = 2u;
const SIGN_SUIT: f32 = 28.0 * UNIT;
const SIGN_GLYPH: f32 = 24.0 * UNIT;
const HEAD_RADIUS: f32 = 11.0;
const HEAD_HALF: f32 = 19.0;
const HANDLE_FROM: f32 = 8.0;
const HANDLE_TO: f32 = 112.0;
const BLOCK_RADIUS: f32 = 26.0;
const BLOCK_HEIGHT: f32 = 8.0;
const EYE_HEIGHT: f32 = EYE / UNIT;
const FAR: f32 = 1024.0;
const TOUCH: f32 = 0.03125;
const MARCH_STEPS: u32 = 48u;
const DIMMEST: f32 = 0.03125;
const HEARTWOOD: vec3f = vec3f(0.21875, 0.0859375, 0.046875);
const SAPWOOD: vec3f = vec3f(0.5625, 0.265625, 0.140625);
const BRASS: vec3f = vec3f(1.0, 0.8125, 0.46875);
const WARM_DARK: vec3f = vec3f(1.0, 0.75, 0.625);

fn sign_mark(at: vec2f, shown: u32, ground: vec3f, paint: vec3f) -> vec3f {
	if (shown == 0u) {
		return ground;
	}
	let still = Trail(vec2f(0.0), vec2f(1.0, 0.0), 1.0);
	if (shown > SUIT_SHAPES) {
		let s = SUIT_UNITS / (SIGN_SUIT * scene.card_width);
		return mix(PAPER, paint, fill(at.x * s + 500.0, at.y * s + 500.0, vec2f(1.0 / s), still, shown - 1u));
	}
	let s = GLYPH_UNITS / (SIGN_GLYPH * scene.card_width);
	return mix(ground, paint, fill(at.x * s + 0.5 * GLYPH_WIDTHS[shown - 1u], at.y * s + 0.5 * GLYPH_UNITS, vec2f(1.0 / s), still, shown - 1u));
}

fn sign_belt(at: vec2f, extent: vec2f, depth: f32, turned: f32, before: u32, after: u32, ground: vec3f, paint: vec3f) -> vec4f {
	let seen = belt(at, extent, depth);
	let pitch = 2.0 * extent.y;
	let down = at.y + turned * pitch;
	let upper = sign_mark(vec2f(at.x, down), before, ground, paint);
	let lower = sign_mark(vec2f(at.x, down - pitch), after, ground, paint);
	return vec4f(mix(upper, lower, clamp(down - extent.y + 0.5, 0.0, 1.0)) * seen.x, 1.0) * seen.y;
}

fn wedge_distance(at: vec2f, extent: vec2f, radius: f32) -> f32 {
	let slope = normalize(vec2f(-extent.y, 2.0 * extent.x));
	let sides = vec2f((at.x + extent.x) * slope.x + abs(at.y) * slope.y, at.x - extent.x) + radius;
	return length(max(sides, vec2f(0.0))) + min(max(sides.x, sides.y), 0.0) - radius;
}

fn wedge(at: vec2f, extent: vec2f, radius: f32, depth: f32, dark: f32) -> vec4f {
	let away = wedge_distance(at, extent, radius);
	let thrown = wedge_distance(at + vec2f(LIGHT_X, LIGHT_Y) * depth, extent, radius);
	return vec4f(0.0, 0.0, 0.0, 1.0 - (1.0 - dark) * (1.0 - recess(away, thrown, depth, 1.0))) * clamp(0.5 - away, 0.0, 1.0);
}

struct Gavel {
	head: vec3f,
	stem: vec3f,
	face: vec3f,
	middle: vec2f,
	gavel_shown: f32,
	block_shown: f32,
}

struct Surface {
	paint: vec3f,
	shine: f32,
	metal: f32,
}

fn turned(q: vec2f, center: f32, half_length: f32, radius: f32, rounding: f32) -> f32 {
	let d = vec2f(abs(q.x - center) - half_length, q.y - radius) + rounding;
	return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0) - rounding;
}

fn bead(q: vec2f, center: f32, ring: f32, radius: f32) -> f32 {
	return length(vec2f(q.x - center, q.y - ring)) - radius;
}

fn joined(a: f32, b: f32, fillet: f32) -> f32 {
	let near = max(fillet - abs(a - b), 0.0) / fillet;
	return min(a, b) - near * near * fillet * 0.25;
}

fn head_distance(q: vec2f) -> f32 {
	let core = turned(q, 0.0, 16.0, 6.5, 1.0);
	let belly = turned(q, 0.0, 6.0, 10.0, 1.5);
	let rim = (q.x + q.y - 26.0) * 0.70710678;
	let domed = length(vec2f(q.x + 11.0, q.y)) - 30.0;
	let striking = max(max(turned(q, 15.5, 3.5, 9.5, 1.0), max(rim, domed)), -bead(q, 19.0, 5.5, 1.0));
	return min(joined(core, min(belly, striking), 3.0), bead(q, 10.5, 8.5, 1.0));
}

fn band_distance(q: vec2f) -> f32 {
	return turned(q, 0.0, 3.5, 11.0, 1.0);
}

fn handle_radius(along_handle: f32) -> f32 {
	return 2.0 + 2.0 * smoothed(clamp((along_handle - 20.0) / 64.0, 0.0, 1.0)) - smoothed(clamp((along_handle - 84.0) / 16.0, 0.0, 1.0));
}

fn handle_distance(q: vec2f) -> f32 {
	let shaft = max(q.y - handle_radius(q.x), max(HANDLE_FROM - q.x, q.x - 104.0));
	let collar = min(turned(q, 11.0, 3.0, 5.0, 1.0), bead(q, 16.0, 2.0, 2.0));
	let end = min(bead(q, 98.0, 3.0, 1.0), turned(q, 105.0, 7.0, 4.0, 4.0));
	return min(joined(shaft, collar, 2.0), joined(shaft, end, 1.0));
}

fn block_distance(q: vec2f) -> f32 {
	let foot = turned(q, 1.0, 2.0, BLOCK_RADIUS, 1.0);
	let body = turned(q, 3.0, 5.0, 23.0, 2.0);
	return max(joined(foot, body, 2.0), -turned(q, 12.0, 5.0, 18.0, 1.0));
}

fn head_place(p: vec3f, model: Gavel) -> vec2f {
	let from_head = p - model.head;
	let axial = dot(from_head, model.face);
	return vec2f(abs(axial), length(from_head - model.face * axial));
}

fn handle_place(p: vec3f, model: Gavel) -> vec2f {
	let from_head = p - model.head;
	let axial = dot(from_head, model.stem);
	return vec2f(axial, length(from_head - model.stem * axial));
}

fn block_place(p: vec3f, model: Gavel) -> vec2f {
	return vec2f(p.z, length(p.xy - model.middle));
}

fn part_distances(p: vec3f, model: Gavel) -> vec4f {
	let on_head = head_place(p, model);
	let away = FAR * (1.0 - model.gavel_shown);
	return vec4f(
		head_distance(on_head) + away,
		band_distance(on_head) + away,
		handle_distance(handle_place(p, model)) + away,
		block_distance(block_place(p, model)) + FAR * (1.0 - model.block_shown),
	);
}

fn model_distance(p: vec3f, model: Gavel) -> f32 {
	let parts = part_distances(p, model);
	return min(min(parts.x, parts.y), min(parts.z, parts.w));
}

fn eye_ray(ground: vec2f) -> vec3f {
	return normalize(vec3f(-ground, EYE_HEIGHT));
}

fn traced(ground: vec2f, model: Gavel) -> vec2f {
	let ray = eye_ray(ground);
	var far = max(BLOCK_HEIGHT, (model.head.z + max(HEAD_HALF * abs(model.face.z) + HEAD_RADIUS, -HANDLE_TO * model.stem.z)) * model.gavel_shown) / ray.z;
	var nearest = FAR;
	var away = FAR;
	for (var i = 0u; i < MARCH_STEPS; i++) {
		away = model_distance(vec3f(ground, 0.0) + ray * far, model);
		nearest = min(nearest, away);
		if (away < TOUCH || far < 0.0) {
			break;
		}
		far -= away;
	}
	return vec2f(select(-1.0, far, away < 2.0 * TOUCH), nearest);
}

fn model_normal(p: vec3f, model: Gavel, reach: f32) -> vec3f {
	var sum = vec3f(0.0);
	for (var i = 0u; i < 4u; i++) {
		let way = vec3f(f32(((i + 3u) >> 1u) & 1u), f32((i >> 1u) & 1u), f32(i & 1u)) * 2.0 - 1.0;
		sum += way * model_distance(p + way * reach, model);
	}
	return normalize(sum);
}

fn strip(away: f32, half_width: f32, lamp: f32) -> f32 {
	return max(min(0.5 * lamp, away + half_width) - max(-0.5 * lamp, away - half_width), 0.0) / lamp;
}

fn lamp_way() -> vec3f {
	return normalize(vec3f(LIGHT_X, LIGHT_Y, 1.0));
}

fn rod_cover(p: vec3f, center: vec3f, stem: vec3f, half_length: f32, thin: f32, thick: f32) -> f32 {
	let lamp = lamp_way();
	let from_center = p - center;
	let climb = dot(stem, lamp);
	let flat_stem = stem - lamp * climb;
	let slant = max(length(flat_stem), 0.0078125);
	let beside = from_center - lamp * dot(from_center, lamp);
	let run = dot(beside, flat_stem) / slant;
	let across = sqrt(max(dot(beside, beside) - run * run, 0.0));
	let along_stem = clamp(run / slant, -half_length, half_length);
	let radius = mix(thin, thick, 0.5 + 0.5 * along_stem / half_length);
	let climbed = along_stem * climb - dot(from_center, lamp);
	let size = LIGHT_SIZE * max(climbed * lamp.z, 0.5);
	let cap = max(radius * abs(climb), 1.0);
	let over_run = max(abs(run) - half_length * slant, 0.0);
	let near = length(vec2f(over_run / cap, across / radius));
	let steep = length(vec2f(over_run / (cap * cap), across / (radius * radius)));
	let edge = select(near * (near - 1.0) / max(steep, 0.0000152587890625), -min(cap, radius), near < 0.0078125);
	let share = strip(abs(run), half_length * slant + cap, size) * strip(across, radius, size);
	return smoothed(min(share, clamp(0.5 - edge / size, 0.0, 1.0))) * step(0.0, climbed);
}

fn ball_dimming(p: vec3f, normal: vec3f, center: vec3f, radius: f32) -> f32 {
	let way = center - p;
	let far = max(length(way), radius);
	return max(dot(normal, way), 0.0) * radius * radius / (far * far * far);
}

fn head_dimming(p: vec3f, normal: vec3f, model: Gavel) -> f32 {
	let near = 1.0 - ball_dimming(p, normal, model.head + model.face * 8.0, HEAD_RADIUS);
	let far = 1.0 - ball_dimming(p, normal, model.head - model.face * 8.0, HEAD_RADIUS);
	return 1.0 - near * far;
}

fn handle_dimming(p: vec3f, normal: vec3f, model: Gavel) -> f32 {
	let along_handle = dot(p - model.head, model.stem);
	let on_handle = clamp(along_handle, HANDLE_FROM, HANDLE_TO);
	let way = model.head + model.stem * on_handle - p;
	let radius = handle_radius(on_handle);
	let far = max(length(way), radius);
	return max(dot(normal, way), 0.0) * radius / (far * far) * (1.0 - smoothed(clamp(abs(along_handle - on_handle) / 16.0, 0.0, 1.0)));
}

fn block_dimming(p: vec3f, model: Gavel) -> f32 {
	let away = max(length(p.xy - model.middle) - BLOCK_RADIUS, 0.0);
	return blocked(away, BLOCK_HEIGHT) * fading(away, BLOCK_HEIGHT);
}

fn head_cover(p: vec3f, model: Gavel) -> f32 {
	return rod_cover(p, model.head, model.face, HEAD_HALF, HEAD_RADIUS, HEAD_RADIUS);
}

fn handle_cover(p: vec3f, model: Gavel) -> f32 {
	return rod_cover(p, model.head + model.stem * 0.5 * (HANDLE_FROM + HANDLE_TO), model.stem, 0.5 * (HANDLE_TO - HANDLE_FROM), 2.0, 5.0);
}

fn felt_darkness(ground: vec2f, model: Gavel) -> f32 {
	let p = vec3f(ground, 0.0);
	let up = vec3f(0.0, 0.0, 1.0);
	let around = (1.0 - head_dimming(p, up, model) * model.gavel_shown) * (1.0 - handle_dimming(p, up, model) * model.gavel_shown) * (1.0 - block_dimming(p, model) * model.block_shown);
	let block_middle = vec3f(model.middle, 0.5 * BLOCK_HEIGHT);
	let beneath = max(max(head_cover(p, model), handle_cover(p, model)) * model.gavel_shown, rod_cover(p, block_middle, up, 0.5 * BLOCK_HEIGHT, BLOCK_RADIUS, 24.0) * model.block_shown);
	return AMBIENT * max(1.0 - around - DIMMEST, 0.0) / (1.0 - DIMMEST) + (1.0 - AMBIENT) * beneath;
}

fn wood(q: vec3f, seed: f32) -> vec3f {
	let along_grain = q.x / 32.0 + 512.0 + seed;
	let wander = cloud(along_grain, (q.y + 2.0 * q.z) / 16.0 + 512.0) - 0.5;
	let ring = length(q.yz - vec2f(-9.0, 14.0)) + 4.0 * wander;
	let early = 0.5 + 0.5 * sin(ring * 1.5);
	let pores = cloud(2.0 * (q.y + q.z) + 512.0, q.x / 12.0 + 512.0 + seed);
	return mix(HEARTWOOD, SAPWOOD, clamp(0.25 + 0.5 * early * early + 0.5 * (pores - 0.5), 0.0, 1.0));
}

fn model_surface(p: vec3f, model: Gavel, parts: vec4f) -> Surface {
	let from_head = p - model.head;
	let side = cross(model.stem, model.face);
	let own = vec3f(dot(from_head, model.stem), dot(from_head, model.face), dot(from_head, side));
	let away = min(min(parts.x, parts.y), min(parts.z, parts.w));
	if (parts.y == away) {
		return Surface(BRASS, 1.0, 1.0);
	}
	if (parts.x == away) {
		return Surface(wood(own.yxz, 7.0), 1.0, 0.0);
	}
	if (parts.z == away) {
		return Surface(wood(own, 31.0), 1.0, 0.0);
	}
	return Surface(wood(vec3f(p.xy - model.middle, p.z), 57.0) * 0.5, 0.625, 0.0);
}

fn room_light(way: vec3f) -> f32 {
	let lamp = max(dot(way, lamp_way()), 0.0);
	let wall = smoothed(clamp(0.5 - 0.5 * way.y - 0.25 * way.x, 0.0, 1.0));
	return mix(0.125, 0.625, wall * smoothed(clamp(way.z + 0.5, 0.0, 1.0))) + 0.75 * pow(lamp, 12.0);
}

fn model_color(p: vec3f, model: Gavel, px: f32, eye: vec3f) -> vec3f {
	let normal = model_normal(p, model, max(0.25 * px, 0.0625));
	let parts = part_distances(p, model);
	let surface = model_surface(p, model, parts);
	let away = min(min(parts.x, parts.y), min(parts.z, parts.w));
	let on_head = min(parts.x, parts.y) == away;
	let on_handle = parts.z == away;
	let on_block = parts.w == away;
	let raised = p + normal * 0.25;
	let head_there = select(model.gavel_shown, 0.0, on_head);
	let handle_there = select(model.gavel_shown, 0.0, on_handle);
	let block_there = select(model.block_shown, 0.0, on_block);
	var hollow = 0.0;
	for (var i = 0u; i < 3u; i++) {
		let reach = f32(1u << i);
		hollow += max(reach - model_distance(p + normal * reach, model), 0.0) / reach;
	}
	let open_share = (1.0 - head_dimming(raised, normal, model) * head_there) * (1.0 - handle_dimming(raised, normal, model) * handle_there) * exp(-hollow);
	let cover = max(head_cover(raised, model) * head_there, handle_cover(raised, model) * handle_there);
	let lamp_share = (1.0 - cover) * exp(-0.5 * hollow);
	let around = AMBIENT * mix(BOUNCE, 1.0, 0.5 + 0.5 * normal.z) * open_share;
	let direct = (1.0 - AMBIENT) * max(normal.x * LIGHT_X + normal.y * LIGHT_Y + normal.z, 0.0) * lamp_share;
	let mirror = 2.0 * dot(normal, eye) * normal - eye;
	if (surface.metal > 0.5) {
		let mirrored = 0.25 * (around + direct) + room_light(mirror) * mix(open_share, 1.0, 0.25) * mix(0.5, 1.0, lamp_share);
		return surface.paint * mix(WARM_DARK, vec3f(1.0), min(mirrored, 1.0)) * mirrored;
	}
	let glint = max(dot(mirror, lamp_way()), 0.0);
	let grazing = 1.0 - max(dot(normal, eye), 0.0);
	let lacquer = (0.625 * pow(glint, 32.0) + 0.1875 * pow(glint, 6.0)) * lamp_share + 0.125 * grazing * grazing * grazing * open_share;
	return surface.paint * (around + direct) + vec3f(1.0, 0.9375, 0.875) * lacquer * surface.shine;
}

fn gavel(ground: vec2f, model: Gavel) -> vec4f {
	let px = 1.0 / (scene.card_width * UNIT);
	let shaded = vec4f(0.0, 0.0, 0.0, felt_darkness(ground, model));
	if (traced(ground, model).y > px) {
		return shaded;
	}
	var drawn = vec4f(0.0);
	for (var i = 0u; i < 4u; i++) {
		let shift = vec2f(f32(i) - 1.5, f32((i * 2u + i / 2u) & 3u) - 1.5) * 0.25 * px;
		let hit = traced(ground + shift, model);
		if (hit.x > 0.0) {
			let ray = eye_ray(ground + shift);
			drawn += vec4f(min(model_color(vec3f(ground + shift, 0.0) + ray * hit.x, model, px, ray), vec3f(1.0)), 1.0) * 0.25;
		}
	}
	return over(drawn, shaded);
}

@fragment
fn figure_fragment(in: PanelVarying) -> @location(0) vec4f {
	if (in.form == WEDGE) {
		return wedge(in.local, in.extent, in.shape.x, in.shape.y, in.fill.a);
	}
	let light = lamp_light(in.position.xy - 0.5 * scene.viewport);
	if (in.form == SIGN) {
		let seen = sign_belt(in.local, in.extent, in.shape.x, in.shape.y, u32(in.shape.z), u32(in.shape.w), in.fill.rgb, in.edge.rgb);
		return vec4f(seen.rgb * light, seen.a);
	}
	let parts = in.form >> 2u;
	let model = Gavel(in.fill.xyz, in.edge.xyz, in.shape.xyz, vec2f(in.fill.w, in.edge.w), f32(parts & GAVEL_SHOWN), f32((parts & BLOCK_SHOWN) >> 1u));
	let drawn = gavel(in.local / (scene.card_width * UNIT), model);
	return vec4f(drawn.rgb * light, drawn.a);
}
