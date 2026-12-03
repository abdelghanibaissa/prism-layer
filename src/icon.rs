/// Generates a sleek rounded violet-to-cyan layered diamond icon as an RGBA buffer.
pub fn generate_rgba_icon(size: u32) -> Vec<u8> {
    let mut rgba = Vec::with_capacity((size * size * 4) as usize);
    let s = size as f32;
    let cx = (s - 1.0) / 2.0;
    let cy = (s - 1.0) / 2.0;
    let r_corner = s * 0.24;
    let half = s / 2.0;

    let rounded_rect_sdf = |px: f32, py: f32, hw: f32, hh: f32, rad: f32| -> f32 {
        let qx = (px - cx).abs() - (hw - rad);
        let qy = (py - cy).abs() - (hh - rad);
        qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - rad
    };

    for y in 0..size {
        for x in 0..size {
            let fx = x as f32;
            let fy = y as f32;
            let d = rounded_rect_sdf(fx, fy, half - 1.5, half - 1.5, r_corner);
            if d > 1.0 {
                rgba.extend_from_slice(&[0, 0, 0, 0]);
                continue;
            }

            let alpha = if d <= 0.0 { 1.0 } else { (1.0 - d).max(0.0) };
            let t = (fx + fy) / (2.0 * s);

            let (mut r, mut g, mut b) = if t < 0.55 {
                let k = t / 0.55;
                (
                    118.0 * (1.0 - k) + 79.0 * k,
                    58.0 * (1.0 - k) + 70.0 * k,
                    237.0 * (1.0 - k) + 229.0 * k,
                )
            } else {
                let k = (t - 0.55) / 0.45;
                (
                    79.0 * (1.0 - k) + 6.0 * k,
                    70.0 * (1.0 - k) + 182.0 * k,
                    229.0 * (1.0 - k) + 212.0 * k,
                )
            };

            if d > -2.2 && d < -0.4 {
                r = (r + 42.0).min(255.0);
                g = (g + 42.0).min(255.0);
                b = (b + 48.0).min(255.0);
            }

            let nx = (fx - cx) / (s * 0.34);
            let ny = (fy - cy) / (s * 0.34);
            let d1 = nx.abs() + ((ny + 0.22) * 1.45).abs();
            let d2 = nx.abs() + ((ny - 0.28) * 1.45).abs();

            if d1 <= 0.88 {
                let mix = 0.95;
                r = r * (1.0 - mix) + 255.0 * mix;
                g = g * (1.0 - mix) + 255.0 * mix;
                b = b * (1.0 - mix) + 255.0 * mix;
            } else if d2 <= 0.88 && ((ny - 0.28) * 1.45).abs() > 0.18 {
                let mix = 0.55;
                r = r * (1.0 - mix) + 224.0 * mix;
                g = g * (1.0 - mix) + 242.0 * mix;
                b = b * (1.0 - mix) + 254.0 * mix;
            }

            rgba.push(r.round().clamp(0.0, 255.0) as u8);
            rgba.push(g.round().clamp(0.0, 255.0) as u8);
            rgba.push(b.round().clamp(0.0, 255.0) as u8);
            rgba.push((alpha * 255.0).round().clamp(0.0, 255.0) as u8);
        }
    }

    rgba
}
