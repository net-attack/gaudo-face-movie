// The eye vector maps to a horizontal line of length one in movie space.
#[no_mangle]
pub extern "C" fn align_x(x: f64, y: f64, dx: f64, dy: f64) -> f64 {
    (x * dx + y * dy) / (dx * dx + dy * dy)
}

#[no_mangle]
pub extern "C" fn align_y(x: f64, y: f64, dx: f64, dy: f64) -> f64 {
    (y * dx - x * dy) / (dx * dx + dy * dy)
}

#[no_mangle]
pub extern "C" fn ease(t: f64) -> f64 {
    t * t * (3.0 - 2.0 * t)
}
