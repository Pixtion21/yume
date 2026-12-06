// Release builds are GUI-only: no console window on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    yume_lib::run()
}
