"""Accept one Save As dialog owned by an isolated Tracker test process."""
import ctypes as ct
from ctypes import wintypes as wt
import logging
from pathlib import Path
import sys
import time

pid = int(sys.argv[1])
target = Path(sys.argv[2])
action = sys.argv[3] if len(sys.argv) > 3 else 'save'
if action not in ('save', 'cancel', 'close'):
    raise ValueError('Unknown window action')
if not target.is_absolute() or target.exists() or not (target.parent / 'acceptance.log').is_file():
    raise ValueError('Supply a new file inside the acceptance output directory')
logging.basicConfig(filename=target.parent / 'dialogs.log', level=logging.INFO, format='%(asctime)s %(message)s')
user = ct.WinDLL('user32', use_last_error=True)
callback = ct.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
user.GetDlgItem.argtypes = [wt.HWND, ct.c_int]
user.GetDlgItem.restype = wt.HWND
user.GetWindowThreadProcessId.argtypes = [wt.HWND, ct.POINTER(wt.DWORD)]
user.GetClassNameW.argtypes = [wt.HWND, wt.LPWSTR, ct.c_int]
user.SendMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPWSTR]
user.SendMessageW.restype = wt.LPARAM
user.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user.EnumChildWindows.argtypes = [wt.HWND, callback, wt.LPARAM]
user.EnumWindows.argtypes = [callback, wt.LPARAM]
user.IsWindowVisible.argtypes = [wt.HWND]
windows = []
edits = []


def kind(handle):
    name = ct.create_unicode_buffer(128)
    user.GetClassNameW(handle, name, len(name))
    return name.value


@callback
def collect(handle, _):
    owner = wt.DWORD()
    user.GetWindowThreadProcessId(handle, ct.byref(owner))
    if action == 'close':
        if owner.value == pid and kind(handle) == 'Chrome_WidgetWin_1' and user.IsWindowVisible(handle):
            windows.append(handle)
    elif owner.value == pid and kind(handle) == '#32770' and user.IsWindowVisible(handle):
        title = ct.create_unicode_buffer(256)
        user.SendMessageW(handle, 0x000D, len(title), title)
        if title.value in {'Save Book Editorial Tracker project file', 'Save compiled manuscript', 'Save verified project copy',
                           'Save Book Editorial Tracker export', 'Save a v0.6.2 recovery copy before changing this project'}:
            windows.append(handle)
    return True


@callback
def collect_edit(handle, _):
    if kind(handle) == 'Edit' and user.IsWindowVisible(handle):
        edits.append(handle)
    return True


logging.info('Input PID %s output %s', pid, target)
for attempt in range(100):
    windows.clear()
    edits.clear()
    user.EnumWindows(collect, 0)
    if len(windows) == 1:
        dialog = windows[0]
        if action in ('cancel', 'close'):
            if not user.PostMessageW(dialog, 0x0010, 0, 0):
                break
            logging.info('action=%s WM_CLOSE processed=1 matched=1 failures=0', action)
            sys.exit(0)
        user.EnumChildWindows(dialog, collect_edit, 0)
        button = user.GetDlgItem(dialog, 1)
        if button and len(edits) == 1:
            text = ct.create_unicode_buffer(str(target))
            if not user.SendMessageW(edits[0], 0x000C, 0, text):
                break
            time.sleep(0.25)
            actual = ct.create_unicode_buffer(2048)
            user.SendMessageW(edits[0], 0x000D, len(actual), actual)
            if actual.value != str(target):
                logging.error('Filename readback did not match')
                break
            if not user.PostMessageW(dialog, 0x0111, 1, button):
                break
            logging.info('processed=1 matched=1 failures=0')
            sys.exit(0)
    time.sleep(0.1)
logging.error('processed=1 matched=0 failures=1 dialogs=%s edits=%s', len(windows), len(edits))
sys.exit(1)
