using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace PromptLensBridge
{
    internal static class Native
    {
        public const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        public const int SW_RESTORE = 9;

        public const ushort VK_CONTROL = 0x11;
        public const ushort VK_MENU = 0x12;
        public const ushort VK_LMENU = 0xA4;
        public const ushort VK_RMENU = 0xA5;
        public const ushort VK_A = 0x41;
        public const ushort VK_C = 0x43;
        public const ushort VK_V = 0x56;

        public const uint INPUT_KEYBOARD = 1;
        public const uint KEYEVENTF_KEYUP = 0x0002;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct INPUT
        {
            public uint type;
            public InputUnion U;
        }

        [StructLayout(LayoutKind.Explicit)]
        public struct InputUnion
        {
            [FieldOffset(0)] public MOUSEINPUT mi;
            [FieldOffset(0)] public KEYBDINPUT ki;
            [FieldOffset(0)] public HARDWAREINPUT hi;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct MOUSEINPUT
        {
            public int dx;
            public int dy;
            public uint mouseData;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct KEYBDINPUT
        {
            public ushort wVk;
            public ushort wScan;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct HARDWAREINPUT
        {
            public uint uMsg;
            public ushort wParamL;
            public ushort wParamH;
        }

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hWnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        public static extern uint GetClipboardSequenceNumber();

        [DllImport("user32.dll", SetLastError = true)]
        public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        public static void EnableDpiAwareness()
        {
            try
            {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return;
            }
            catch { }
            try
            {
                SetProcessDPIAware();
            }
            catch { }
        }

        public static RECT GetAccurateRect(IntPtr hwnd)
        {
            RECT r;
            int hr = DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT)));
            if (hr == 0 && (r.Right - r.Left) > 0 && (r.Bottom - r.Top) > 0)
            {
                return r;
            }
            GetWindowRect(hwnd, out r);
            return r;
        }

        private static INPUT KeyInput(ushort vk, bool keyUp)
        {
            INPUT inp = new INPUT();
            inp.type = INPUT_KEYBOARD;
            inp.U.ki.wVk = vk;
            inp.U.ki.wScan = 0;
            inp.U.ki.dwFlags = keyUp ? KEYEVENTF_KEYUP : 0;
            inp.U.ki.time = 0;
            inp.U.ki.dwExtraInfo = IntPtr.Zero;
            return inp;
        }

        public static void WaitModifiersReleased(int maxWaitMs)
        {
            int waited = 0;
            while (waited < maxWaitMs)
            {
                bool altDown = (GetAsyncKeyState(VK_MENU) & 0x8000) != 0
                            || (GetAsyncKeyState(VK_LMENU) & 0x8000) != 0
                            || (GetAsyncKeyState(VK_RMENU) & 0x8000) != 0;
                if (!altDown) break;
                Thread.Sleep(4);
                waited += 4;
            }
            // Ensure Alt state is cleared before injecting Ctrl shortcuts
            INPUT[] ups = new INPUT[]
            {
                KeyInput(VK_LMENU, true),
                KeyInput(VK_RMENU, true),
                KeyInput(VK_MENU, true)
            };
            SendInput((uint)ups.Length, ups, Marshal.SizeOf(typeof(INPUT)));
            Thread.Sleep(6);
        }

        public static void SendCtrlKey(ushort vk)
        {
            INPUT[] inputs = new INPUT[]
            {
                KeyInput(VK_CONTROL, false),
                KeyInput(vk, false),
                KeyInput(vk, true),
                KeyInput(VK_CONTROL, true)
            };
            SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
        }
    }

    internal static class Program
    {
        private static string EscapeJson(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            StringBuilder sb = new StringBuilder(s.Length + 8);
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                switch (c)
                {
                    case '\\': sb.Append("\\\\"); break;
                    case '"': sb.Append("\\\""); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20)
                            sb.AppendFormat("\\u{0:x4}", (int)c);
                        else
                            sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }

        private static string GetStringProp(string json, string key)
        {
            Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"([^\"]*)\"");
            return m.Success ? m.Groups[1].Value : "";
        }

        private static long GetLongProp(string json, string key)
        {
            Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(-?\\d+)");
            long val;
            return m.Success && long.TryParse(m.Groups[1].Value, out val) ? val : 0;
        }

        private static bool GetBoolProp(string json, string key, bool fallback)
        {
            Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(true|false)");
            if (!m.Success) return fallback;
            return m.Groups[1].Value == "true";
        }

        private static string RectJson(Native.RECT r)
        {
            int w = Math.Max(0, r.Right - r.Left);
            int h = Math.Max(0, r.Bottom - r.Top);
            return string.Format("{{\"x\":{0},\"y\":{1},\"width\":{2},\"height\":{3}}}", r.Left, r.Top, w, h);
        }

        private static void Emit(string json)
        {
            Console.Out.WriteLine(json);
            Console.Out.Flush();
        }

        private static bool WaitClipboardChange(uint beforeSeq, int timeoutMs)
        {
            int waited = 0;
            while (waited < timeoutMs)
            {
                if (Native.GetClipboardSequenceNumber() != beforeSeq) return true;
                Thread.Sleep(4);
                waited += 4;
            }
            return Native.GetClipboardSequenceNumber() != beforeSeq;
        }

        private static string HandleForeground()
        {
            IntPtr hwnd = Native.GetForegroundWindow();
            if (hwnd == IntPtr.Zero)
            {
                return "{\"ok\":true,\"hwnd\":0,\"pid\":0,\"processName\":\"\",\"title\":\"\",\"minimized\":false,\"rect\":{\"x\":0,\"y\":0,\"width\":0,\"height\":0}}";
            }

            uint pid = 0;
            Native.GetWindowThreadProcessId(hwnd, out pid);
            string procName = "";
            if (pid > 0)
            {
                try
                {
                    using (Process p = Process.GetProcessById((int)pid))
                    {
                        procName = p.ProcessName ?? "";
                    }
                }
                catch { }
            }

            StringBuilder titleBuf = new StringBuilder(512);
            Native.GetWindowText(hwnd, titleBuf, titleBuf.Capacity);
            bool minimized = Native.IsIconic(hwnd);
            Native.RECT rect = Native.GetAccurateRect(hwnd);

            return string.Format(
                "{{\"ok\":true,\"hwnd\":{0},\"pid\":{1},\"processName\":\"{2}\",\"title\":\"{3}\",\"minimized\":{4},\"rect\":{5}}}",
                hwnd.ToInt64(),
                pid,
                EscapeJson(procName),
                EscapeJson(titleBuf.ToString()),
                minimized ? "true" : "false",
                RectJson(rect)
            );
        }

        private static string HandleRect(long hwndVal)
        {
            IntPtr hwnd = new IntPtr(hwndVal);
            if (hwnd == IntPtr.Zero || !Native.IsWindow(hwnd))
            {
                return "{\"ok\":true,\"valid\":false,\"visible\":false,\"minimized\":false,\"rect\":{\"x\":0,\"y\":0,\"width\":0,\"height\":0}}";
            }
            bool visible = Native.IsWindowVisible(hwnd);
            bool minimized = Native.IsIconic(hwnd);
            Native.RECT rect = Native.GetAccurateRect(hwnd);
            return string.Format(
                "{{\"ok\":true,\"valid\":true,\"visible\":{0},\"minimized\":{1},\"rect\":{2}}}",
                visible ? "true" : "false",
                minimized ? "true" : "false",
                RectJson(rect)
            );
        }

        private static string HandleFocus(long hwndVal)
        {
            IntPtr hwnd = new IntPtr(hwndVal);
            if (hwnd != IntPtr.Zero && Native.IsWindow(hwnd))
            {
                if (Native.IsIconic(hwnd)) Native.ShowWindow(hwnd, Native.SW_RESTORE);
                Native.SetForegroundWindow(hwnd);
            }
            return "{\"ok\":true}";
        }

        private static string HandleCapture(long hwndVal, bool selectAllIfEmpty)
        {
            IntPtr hwnd = new IntPtr(hwndVal);
            Native.WaitModifiersReleased(110);
            if (hwnd != IntPtr.Zero && Native.IsWindow(hwnd) && Native.GetForegroundWindow() != hwnd)
            {
                Native.SetForegroundWindow(hwnd);
                Thread.Sleep(15);
            }

            uint seq0 = Native.GetClipboardSequenceNumber();
            Native.SendCtrlKey(Native.VK_C);
            bool copied = WaitClipboardChange(seq0, 45);
            bool usedSelectAll = false;

            if (!copied && selectAllIfEmpty)
            {
                usedSelectAll = true;
                uint seq1 = Native.GetClipboardSequenceNumber();
                Native.SendCtrlKey(Native.VK_A);
                Thread.Sleep(18);
                Native.SendCtrlKey(Native.VK_C);
                copied = WaitClipboardChange(seq1, 90);
            }

            return string.Format(
                "{{\"ok\":true,\"copied\":{0},\"usedSelectAll\":{1}}}",
                copied ? "true" : "false",
                usedSelectAll ? "true" : "false"
            );
        }

        private static string HandleCaptureForeground(bool selectAllIfEmpty, long excludePid)
        {
            IntPtr hwnd = Native.GetForegroundWindow();
            if (hwnd == IntPtr.Zero)
            {
                return "{\"ok\":true,\"hwnd\":0,\"pid\":0,\"processName\":\"\",\"title\":\"\",\"minimized\":false,\"rect\":{\"x\":0,\"y\":0,\"width\":0,\"height\":0},\"copied\":false,\"usedSelectAll\":false}";
            }

            uint pid = 0;
            Native.GetWindowThreadProcessId(hwnd, out pid);
            string procName = "";
            if (pid > 0)
            {
                try
                {
                    using (Process p = Process.GetProcessById((int)pid))
                    {
                        procName = p.ProcessName ?? "";
                    }
                }
                catch { }
            }

            StringBuilder titleBuf = new StringBuilder(512);
            Native.GetWindowText(hwnd, titleBuf, titleBuf.Capacity);
            bool minimized = Native.IsIconic(hwnd);
            Native.RECT rect = Native.GetAccurateRect(hwnd);

            bool copied = false;
            bool usedSelectAll = false;

            if (excludePid <= 0 || pid != (uint)excludePid)
            {
                Native.WaitModifiersReleased(110);
                if (Native.GetForegroundWindow() != hwnd)
                {
                    Native.SetForegroundWindow(hwnd);
                    Thread.Sleep(15);
                }

                uint seq0 = Native.GetClipboardSequenceNumber();
                Native.SendCtrlKey(Native.VK_C);
                copied = WaitClipboardChange(seq0, 45);

                if (!copied && selectAllIfEmpty)
                {
                    usedSelectAll = true;
                    uint seq1 = Native.GetClipboardSequenceNumber();
                    Native.SendCtrlKey(Native.VK_A);
                    Thread.Sleep(18);
                    Native.SendCtrlKey(Native.VK_C);
                    copied = WaitClipboardChange(seq1, 90);
                }
            }

            return string.Format(
                "{{\"ok\":true,\"hwnd\":{0},\"pid\":{1},\"processName\":\"{2}\",\"title\":\"{3}\",\"minimized\":{4},\"rect\":{5},\"copied\":{6},\"usedSelectAll\":{7}}}",
                hwnd.ToInt64(),
                pid,
                EscapeJson(procName),
                EscapeJson(titleBuf.ToString()),
                minimized ? "true" : "false",
                RectJson(rect),
                copied ? "true" : "false",
                usedSelectAll ? "true" : "false"
            );
        }

        private static string HandlePaste(long hwndVal, bool selectAll)
        {
            IntPtr hwnd = new IntPtr(hwndVal);
            Native.WaitModifiersReleased(110);
            if (hwnd != IntPtr.Zero && Native.IsWindow(hwnd))
            {
                if (Native.IsIconic(hwnd)) Native.ShowWindow(hwnd, Native.SW_RESTORE);
                if (Native.GetForegroundWindow() != hwnd)
                {
                    Native.SetForegroundWindow(hwnd);
                    Thread.Sleep(35);
                }
                else
                {
                    Thread.Sleep(10);
                }
            }

            if (selectAll)
            {
                Native.SendCtrlKey(Native.VK_A);
                Thread.Sleep(22);
            }

            Native.SendCtrlKey(Native.VK_V);
            return "{\"ok\":true}";
        }

        [STAThread]
        private static int Main()
        {
            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = Encoding.UTF8;
            Native.EnableDpiAwareness();

            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                line = line.Trim();
                if (line.Length == 0) continue;

                try
                {
                    string cmd = GetStringProp(line, "cmd");
                    switch (cmd)
                    {
                        case "foreground":
                            Emit(HandleForeground());
                            break;
                        case "rect":
                            Emit(HandleRect(GetLongProp(line, "hwnd")));
                            break;
                        case "focus":
                            Emit(HandleFocus(GetLongProp(line, "hwnd")));
                            break;
                        case "capture":
                            Emit(HandleCapture(GetLongProp(line, "hwnd"), GetBoolProp(line, "selectAllIfEmpty", true)));
                            break;
                        case "capture-fg":
                            Emit(HandleCaptureForeground(GetBoolProp(line, "selectAllIfEmpty", true), GetLongProp(line, "excludePid")));
                            break;
                        case "paste":
                            Emit(HandlePaste(GetLongProp(line, "hwnd"), GetBoolProp(line, "selectAll", false)));
                            break;
                        case "quit":
                            return 0;
                        default:
                            Emit("{\"ok\":false,\"error\":\"unknown_cmd\"}");
                            break;
                    }
                }
                catch (Exception ex)
                {
                    Emit("{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}");
                }
            }
            return 0;
        }
    }
}
