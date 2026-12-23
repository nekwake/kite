//! macOS shows no banner for the app in front unless its notification delegate
//! asks for one. The notification library's delegate doesn't, so notifications
//! sent while Kite is focused went straight to Notification Center unseen.

use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
use objc2::sel;

unsafe extern "C-unwind" fn should_present(_: &AnyObject, _: Sel, _: *mut AnyObject, _: *mut AnyObject) -> Bool {
    Bool::YES
}

/// Has to run before the first notification: the system looks the method up when
/// the library registers its delegate. False if the library's class is gone.
pub fn show_in_front() -> bool {
    let Some(cls) = AnyClass::get(c"NotificationCenterDelegate") else { return false };
    let method = sel!(userNotificationCenter:shouldPresentNotification:);
    if cls.instance_method(method).is_some() {
        return true;
    }
    #[cfg(target_arch = "aarch64")]
    let types = c"B@:@@"; // BOOL is a bool on Apple Silicon and a signed char on Intel
    #[cfg(not(target_arch = "aarch64"))]
    let types = c"c@:@@";
    // SAFETY: the signature is the one NSUserNotificationCenterDelegate declares
    // for this method, and it matches `types`.
    unsafe {
        let imp: Imp = std::mem::transmute(should_present as unsafe extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject, *mut AnyObject) -> Bool);
        class_addMethod(cls as *const AnyClass as *mut AnyClass, method, imp, types.as_ptr()).as_bool()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delegate_asks_for_the_banner() {
        assert!(show_in_front());
        assert!(show_in_front()); // a second call changes nothing
        let cls = AnyClass::get(c"NotificationCenterDelegate").unwrap();
        let none: *mut AnyObject = std::ptr::null_mut();
        let yes: Bool = unsafe {
            let delegate: *mut AnyObject = objc2::msg_send![cls, new];
            objc2::msg_send![delegate, userNotificationCenter: none, shouldPresentNotification: none]
        };
        assert!(yes.as_bool());
    }
}
