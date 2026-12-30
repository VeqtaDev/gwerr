//! La fenêtre où un plugin dessine son interface : une vraie fenêtre Windows, posée devant celle de Gwerr.
use crate::{com::Frame, kinds::Happening};
use std::{cell::Cell, ffi::c_void};
use vst3::{
    ComPtr, ComWrapper,
    Steinberg::{kPlatformTypeHWND, kResultOk, kResultTrue, IPlugFrame, IPlugView, IPlugViewContentScaleSupport, IPlugViewContentScaleSupportTrait, IPlugViewTrait, ViewRect},
};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
    Graphics::{
        Dwm::{DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE},
        Gdi::{CreateSolidBrush, GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    },
    System::LibraryLoader::GetModuleHandleW,
    UI::{HiDpi::{AdjustWindowRectExForDpi, GetDpiForWindow}, WindowsAndMessaging::*},
};

const CLASS: *const u16 = windows_sys::w!("GwerrPlugin");
/// Les couleurs de fond de Gwerr (--canvas, src/index.css), en 0x00BBVVRR.
const DARK: u32 = 0x001A_1717;
const LIGHT: u32 = 0x00FF_FFFF;

struct State {
    view: ComPtr<IPlugView>,
    /// Une taille imposée par le plugin ne lui est pas renvoyée comme une demande.
    resizable: bool,
    _frame: ComWrapper<Frame>,
    tell: Box<dyn Fn(Happening)>,
    closing: Cell<bool>,
}

pub struct Window(HWND);

impl Window {
    pub fn open(view: ComPtr<IPlugView>, owner: isize, title: &str, dark: bool, tell: Box<dyn Fn(Happening)>) -> Option<Self> {
        let owner = owner as HWND;
        // SÛRETÉ : tout se passe sur le fil de la fenêtre ; `State` vit jusqu'à WM_NCDESTROY.
        unsafe {
            if view.isPlatformTypeSupported(kPlatformTypeHWND) != kResultTrue {
                return None;
            }
            let instance = GetModuleHandleW(std::ptr::null());
            let class = WNDCLASSW { lpfnWndProc: Some(proc), hInstance: instance, lpszClassName: CLASS, hCursor: LoadCursorW(std::ptr::null_mut(), IDC_ARROW), hbrBackground: CreateSolidBrush(DARK), hIcon: SendMessageW(owner, WM_GETICON, ICON_BIG as usize, 0) as _, ..std::mem::zeroed() };
            // Une deuxième fois, la classe existe déjà : c'est voulu.
            RegisterClassW(&class);

            let resizable = view.canResize() == kResultTrue;
            let style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_CLIPCHILDREN | WS_CLIPSIBLINGS | if resizable { WS_THICKFRAME | WS_MAXIMIZEBOX } else { 0 };
            let title: Vec<u16> = title.encode_utf16().chain([0]).collect();
            let hwnd = CreateWindowExW(0, CLASS, title.as_ptr(), style, CW_USEDEFAULT, CW_USEDEFAULT, 480, 320, owner, std::ptr::null_mut(), instance, std::ptr::null());
            if hwnd.is_null() {
                return None;
            }
            let (on, caption) = (dark as i32, if dark { DARK } else { LIGHT });
            DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE as u32, &on as *const _ as *const c_void, 4);
            DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR as u32, &caption as *const _ as *const c_void, 4);

            let frame = ComWrapper::new(Frame(Cell::new(hwnd as isize)));
            if let Some(f) = frame.as_com_ref::<IPlugFrame>() {
                view.setFrame(f.as_ptr());
            }
            if let Some(s) = view.cast::<IPlugViewContentScaleSupport>() {
                s.setContentScaleFactor(GetDpiForWindow(hwnd) as f32 / 96.0);
            }
            let mut size = ViewRect { left: 0, top: 0, right: 480, bottom: 320 };
            view.getSize(&mut size);
            place(hwnd, owner, size.right - size.left, size.bottom - size.top);
            if view.attached(hwnd as _, kPlatformTypeHWND) != kResultOk {
                view.setFrame(std::ptr::null_mut());
                DestroyWindow(hwnd);
                return None;
            }
            // Certains ne connaissent leur vraie taille qu'une fois attachés.
            if view.getSize(&mut size) == kResultOk {
                place(hwnd, owner, size.right - size.left, size.bottom - size.top);
            }
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, Box::into_raw(Box::new(State { view, resizable, _frame: frame, tell, closing: Cell::new(false) })) as isize);
            ShowWindow(hwnd, SW_SHOW);
            Some(Self(hwnd))
        }
    }

    pub fn front(&self) {
        // SÛRETÉ : la fenêtre existe tant que `self` existe.
        unsafe {
            ShowWindow(self.0, SW_SHOWNORMAL);
            SetForegroundWindow(self.0);
        }
    }
}
impl Drop for Window {
    fn drop(&mut self) {
        // SÛRETÉ : fil de la fenêtre.
        unsafe {
            if let Some(s) = state(self.0) {
                s.closing.set(true);
            }
            DestroyWindow(self.0);
        }
    }
}

unsafe fn state<'a>(hwnd: HWND) -> Option<&'a State> {
    (GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const State).as_ref()
}

/// La taille de la fenêtre entière pour que l'intérieur fasse `w` × `h`.
unsafe fn outer(hwnd: HWND, w: i32, h: i32) -> (i32, i32) {
    let mut r = RECT { left: 0, top: 0, right: w, bottom: h };
    AdjustWindowRectExForDpi(&mut r, GetWindowLongW(hwnd, GWL_STYLE) as u32, 0, 0, GetDpiForWindow(hwnd));
    (r.right - r.left, r.bottom - r.top)
}
/// Au milieu de la fenêtre de Gwerr, sans jamais sortir de l'écran.
unsafe fn place(hwnd: HWND, owner: HWND, w: i32, h: i32) {
    let (w, h) = outer(hwnd, w, h);
    let mut o: RECT = std::mem::zeroed();
    GetWindowRect(owner, &mut o);
    let mut m = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..std::mem::zeroed() };
    GetMonitorInfoW(MonitorFromWindow(owner, MONITOR_DEFAULTTONEAREST), &mut m);
    let at = |lo: i32, hi: i32, low: i32, high: i32, size: i32| ((lo + hi - size) / 2).min(high - size).max(low);
    SetWindowPos(hwnd, std::ptr::null_mut(), at(o.left, o.right, m.rcWork.left, m.rcWork.right, w), at(o.top, o.bottom, m.rcWork.top, m.rcWork.bottom, h), w, h, SWP_NOZORDER | SWP_NOACTIVATE);
}
/// Le plugin demande cette taille.
pub fn fit(hwnd: *mut c_void, w: i32, h: i32) {
    // SÛRETÉ : appelé par le plugin, sur le fil de la fenêtre, tant qu'elle existe.
    unsafe {
        let (w, h) = outer(hwnd, w, h);
        SetWindowPos(hwnd, std::ptr::null_mut(), 0, 0, w, h, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOMOVE);
    }
}

unsafe extern "system" fn proc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    let Some(s) = state(hwnd) else { return DefWindowProcW(hwnd, msg, w, l) };
    match msg {
        WM_SIZE if w as u32 != SIZE_MINIMIZED => {
            let mut r = ViewRect { left: 0, top: 0, right: (l & 0xffff) as i32, bottom: (l >> 16 & 0xffff) as i32 };
            s.view.onSize(&mut r);
            0
        }
        WM_SIZING if s.resizable => {
            // Le plugin corrige la taille pendant qu'on tire : beaucoup gardent leurs proportions.
            let r = &mut *(l as *mut RECT);
            let (ow, oh) = outer(hwnd, 0, 0);
            let mut v = ViewRect { left: 0, top: 0, right: r.right - r.left - ow, bottom: r.bottom - r.top - oh };
            if s.view.checkSizeConstraint(&mut v) == kResultTrue {
                let (nw, nh) = (v.right - v.left + ow, v.bottom - v.top + oh);
                if matches!(w as u32, WMSZ_LEFT | WMSZ_TOPLEFT | WMSZ_BOTTOMLEFT) { r.left = r.right - nw } else { r.right = r.left + nw }
                if matches!(w as u32, WMSZ_TOP | WMSZ_TOPLEFT | WMSZ_TOPRIGHT) { r.top = r.bottom - nh } else { r.bottom = r.top + nh }
            }
            1
        }
        WM_KEYDOWN if w == 0x20 && l & (1 << 30) == 0 => {
            (s.tell)(Happening::Space);
            0
        }
        WM_SETFOCUS => {
            s.view.onFocus(1);
            0
        }
        WM_CLOSE => {
            DestroyWindow(hwnd);
            0
        }
        // Avant la fenêtre du plugin, qui est la fille de celle-ci.
        WM_DESTROY => {
            s.view.setFrame(std::ptr::null_mut());
            s.view.removed();
            0
        }
        WM_NCDESTROY => {
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            let s = Box::from_raw(s as *const State as *mut State);
            if !s.closing.get() {
                (s.tell)(Happening::Closed);
            }
            0
        }
        _ => DefWindowProcW(hwnd, msg, w, l),
    }
}
