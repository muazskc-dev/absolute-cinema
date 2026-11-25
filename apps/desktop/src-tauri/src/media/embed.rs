//! Native child window that hosts mpv's video output (`--wid`).
//!
//! mpv draws into a child HWND of this host, so the host is positioned over the
//! player area of the webview. Windows only; other platforms report an error and
//! mpv keeps its own window. All calls must run on the thread that created the
//! host (Tauri sync commands run on the main thread, which pumps messages).

#[cfg(windows)]
mod imp {
    use std::ptr::null_mut;

    use windows_sys::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, HWND_TOP, SW_HIDE, SWP_NOACTIVATE, SWP_SHOWWINDOW,
            SetWindowPos, ShowWindow, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS,
        },
    };

    pub struct EmbedHost {
        hwnd: HWND,
    }

    // The HWND is only touched from the main thread; the manager just stores it.
    unsafe impl Send for EmbedHost {}
    unsafe impl Sync for EmbedHost {}

    impl EmbedHost {
        /// Creates a hidden child window of `parent`.
        pub fn create(parent: isize) -> Result<Self, String> {
            let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
            // SAFETY: plain Win32 call with a valid NUL-terminated class name; the
            // parent handle comes from Tauri's main window.
            let hwnd = unsafe {
                CreateWindowExW(
                    0,
                    class.as_ptr(),
                    std::ptr::null(),
                    WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
                    0,
                    0,
                    1,
                    1,
                    parent as HWND,
                    null_mut(),
                    null_mut(),
                    std::ptr::null(),
                )
            };
            if hwnd.is_null() {
                return Err("failed to create the video host window".into());
            }
            Ok(Self { hwnd })
        }

        pub fn wid(&self) -> i64 {
            self.hwnd as isize as i64
        }

        /// Positions the host in physical pixels, relative to the parent's client
        /// area, and shows it. A degenerate rectangle hides it instead.
        pub fn set_bounds(&self, x: i32, y: i32, width: i32, height: i32) {
            if width <= 0 || height <= 0 {
                self.hide();
                return;
            }
            // HWND_TOP on every call: WebView2 sits in the same parent and would
            // otherwise cover the video.
            // SAFETY: `hwnd` is a live window created by `create`.
            unsafe {
                SetWindowPos(
                    self.hwnd,
                    HWND_TOP,
                    x,
                    y,
                    width,
                    height,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
            }
        }

        pub fn hide(&self) {
            // SAFETY: `hwnd` is a live window created by `create`.
            unsafe {
                ShowWindow(self.hwnd, SW_HIDE);
            }
        }
    }

    impl Drop for EmbedHost {
        fn drop(&mut self) {
            // SAFETY: destroying our own window; a failure only means it is gone.
            unsafe {
                DestroyWindow(self.hwnd);
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub struct EmbedHost;

    impl EmbedHost {
        pub fn create(_parent: isize) -> Result<Self, String> {
            Err("embedded playback is only supported on Windows".into())
        }

        pub fn wid(&self) -> i64 {
            0
        }

        pub fn set_bounds(&self, _x: i32, _y: i32, _width: i32, _height: i32) {}

        pub fn hide(&self) {}
    }
}

pub use imp::EmbedHost;
