import ctypes
import time
import tkinter as tk

root = tk.Tk()
root.title("FULLSCREEN GAME TEST")
root.overrideredirect(True)
w = root.winfo_screenwidth()
h = root.winfo_screenheight()
root.geometry(f"{w}x{h}+0+0")
root.configure(bg="#121820")
tk.Label(root, text="FULLSCREEN GAME TEST", fg="white", bg="#121820", font=("Segoe UI", 32)).pack(pady=60)
root.update()

try:
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    hwnd = user32.GetParent(root.winfo_id()) or root.winfo_id()
    fg = user32.GetForegroundWindow()
    fg_tid = user32.GetWindowThreadProcessId(fg, None)
    cur_tid = kernel32.GetCurrentThreadId()
    user32.AttachThreadInput(cur_tid, fg_tid, True)
    user32.SetForegroundWindow(hwnd)
    user32.AttachThreadInput(cur_tid, fg_tid, False)
except Exception:
    pass

end = time.time() + 24
while time.time() < end:
    root.update()
    time.sleep(0.02)
root.destroy()
