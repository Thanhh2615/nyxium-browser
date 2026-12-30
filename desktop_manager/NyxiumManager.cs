using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace NyxiumManager
{
    internal sealed class MainWindow : Form
    {
        private const int WM_NCCALCSIZE = 0x0083;
        private const int WM_NCHITTEST = 0x0084;
        private const int WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCLIENT = 1;
        private const int HTCAPTION = 2;
        private const int HTLEFT = 10;
        private const int HTRIGHT = 11;
        private const int HTTOP = 12;
        private const int HTTOPLEFT = 13;
        private const int HTTOPRIGHT = 14;
        private const int HTBOTTOM = 15;
        private const int HTBOTTOMLEFT = 16;
        private const int HTBOTTOMRIGHT = 17;
        private const int SM_CXFRAME = 32;
        private const int SM_CXPADDEDBORDER = 92;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWCP_ROUND = 2;

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct NCCALCSIZE_PARAMS
        {
            public RECT rgrc0;
            public RECT rgrc1;
            public RECT rgrc2;
            public IntPtr lppos;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MARGINS
        {
            public int cxLeftWidth;
            public int cxRightWidth;
            public int cyTopHeight;
            public int cyBottomHeight;
        }

        private readonly WebView2 webView;
        private readonly NotifyIcon trayIcon;
        private readonly ContextMenuStrip trayMenu;
        private readonly int uiPort;
        private readonly string healthUrl;
        private readonly string appUrl;
        private Process ownedSidecar;
        private bool forceShutdownSidecarOnClose;
        private bool explicitQuit;
        private bool minimizeToTray = true;
        private bool confirmOnExit = true;
        private bool trayHintShown;

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("dwmapi.dll")]
        private static extern int DwmExtendFrameIntoClientArea(IntPtr hWnd, ref MARGINS pMarInset);

        [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern int GetSystemMetrics(int nIndex);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        internal MainWindow(int port)
        {
            uiPort = port;
            healthUrl = string.Format("http://127.0.0.1:{0}/health", uiPort);
            appUrl = string.Format("http://127.0.0.1:{0}/", uiPort);

            Text = "Nyxium Control Center";
            FormBorderStyle = FormBorderStyle.Sizable;
            Padding = new Padding(3);
            ClientSize = new Size(1340, 860);
            MinimumSize = new Size(980, 640);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(9, 9, 11);

            try
            {
                Icon associated = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (associated != null)
                {
                    Icon = associated;
                }
            }
            catch
            {
                // Keep default handle icon if extraction fails
            }

            webView = new WebView2();
            webView.Dock = DockStyle.Fill;
            webView.DefaultBackgroundColor = Color.FromArgb(9, 9, 11);
            Controls.Add(webView);

            trayMenu = new ContextMenuStrip();
            ToolStripMenuItem openItem = new ToolStripMenuItem("Mở Nyxium Control Center");
            openItem.Click += delegate { RestoreFromTray(); };
            ToolStripMenuItem hideItem = new ToolStripMenuItem("Ẩn xuống khay hệ thống");
            hideItem.Click += delegate { HideToTray(false); };
            ToolStripMenuItem quitItem = new ToolStripMenuItem("Thoát Nyxium hoàn toàn");
            quitItem.Click += delegate { QuitCompletely(); };
            trayMenu.Items.Add(openItem);
            trayMenu.Items.Add(hideItem);
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add(quitItem);

            trayIcon = new NotifyIcon();
            trayIcon.Text = "Nyxium Control Center";
            trayIcon.Icon = Icon ?? SystemIcons.Application;
            trayIcon.ContextMenuStrip = trayMenu;
            trayIcon.Visible = true;
            trayIcon.DoubleClick += delegate { RestoreFromTray(); };

            Load += OnFormLoad;
            FormClosing += OnFormClosing;
        }

        private void RestoreFromTray()
        {
            if (InvokeRequired)
            {
                BeginInvoke((MethodInvoker)RestoreFromTray);
                return;
            }
            Show();
            ShowInTaskbar = true;
            if (WindowState == FormWindowState.Minimized)
            {
                WindowState = FormWindowState.Normal;
            }
            Activate();
            SetForegroundWindow(Handle);
        }

        private void HideToTray(bool showHint)
        {
            if (InvokeRequired)
            {
                BeginInvoke((MethodInvoker)delegate { HideToTray(showHint); });
                return;
            }
            ShowInTaskbar = false;
            Hide();
            if (showHint && !trayHintShown)
            {
                trayHintShown = true;
                try
                {
                    trayIcon.ShowBalloonTip(
                        2500,
                        "Nyxium Control Center",
                        "Ứng dụng đang chạy nền dưới khay hệ thống. Nhấp đúp biểu tượng để mở lại.",
                        ToolTipIcon.Info
                    );
                }
                catch
                {
                    // Ignore balloon tip errors on restricted desktops
                }
            }
        }

        private void QuitCompletely()
        {
            if (InvokeRequired)
            {
                BeginInvoke((MethodInvoker)QuitCompletely);
                return;
            }
            if (confirmOnExit && !forceShutdownSidecarOnClose)
            {
                DialogResult answer = MessageBox.Show(
                    this,
                    "Bạn có chắc muốn thoát hoàn toàn Nyxium Control Center không?",
                    "Nyxium Control Center",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question
                );
                if (answer != DialogResult.Yes)
                {
                    return;
                }
            }
            explicitQuit = true;
            Close();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ApplyFramelessChrome();
            ApplyTitleBarTheme(true);
        }

        private void ApplyFramelessChrome()
        {
            try
            {
                int cornerPref = DWMWCP_ROUND;
                DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref cornerPref, 4);
            }
            catch
            {
                // Ignore on Windows 10 builds before DWM corner preference
            }
            try
            {
                MARGINS margins = new MARGINS();
                margins.cxLeftWidth = 0;
                margins.cxRightWidth = 0;
                margins.cyTopHeight = 1;
                margins.cyBottomHeight = 0;
                DwmExtendFrameIntoClientArea(Handle, ref margins);
            }
            catch
            {
                // Ignore DWM frame extend failures
            }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
            {
                if (WindowState == FormWindowState.Maximized)
                {
                    NCCALCSIZE_PARAMS ncParams = (NCCALCSIZE_PARAMS)Marshal.PtrToStructure(m.LParam, typeof(NCCALCSIZE_PARAMS));
                    int pad = Math.Max(0, GetSystemMetrics(SM_CXFRAME) + GetSystemMetrics(SM_CXPADDEDBORDER));
                    ncParams.rgrc0.Left += pad;
                    ncParams.rgrc0.Top += pad;
                    ncParams.rgrc0.Right -= pad;
                    ncParams.rgrc0.Bottom -= pad;
                    Marshal.StructureToPtr(ncParams, m.LParam, false);
                }
                m.Result = IntPtr.Zero;
                return;
            }

            if (m.Msg == WM_NCHITTEST)
            {
                base.WndProc(ref m);
                if (WindowState == FormWindowState.Normal && m.Result == (IntPtr)HTCLIENT)
                {
                    int xy = unchecked((int)m.LParam.ToInt64());
                    int x = (short)(xy & 0xFFFF);
                    int y = (short)((xy >> 16) & 0xFFFF);
                    Point pt = PointToClient(new Point(x, y));
                    const int grip = 6;

                    bool left = pt.X <= grip;
                    bool right = pt.X >= ClientSize.Width - grip;
                    bool top = pt.Y <= grip;
                    bool bottom = pt.Y >= ClientSize.Height - grip;

                    if (top && left) m.Result = (IntPtr)HTTOPLEFT;
                    else if (top && right) m.Result = (IntPtr)HTTOPRIGHT;
                    else if (bottom && left) m.Result = (IntPtr)HTBOTTOMLEFT;
                    else if (bottom && right) m.Result = (IntPtr)HTBOTTOMRIGHT;
                    else if (left) m.Result = (IntPtr)HTLEFT;
                    else if (right) m.Result = (IntPtr)HTRIGHT;
                    else if (top) m.Result = (IntPtr)HTTOP;
                    else if (bottom) m.Result = (IntPtr)HTBOTTOM;
                }
                return;
            }

            base.WndProc(ref m);
        }

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            bool isMax = WindowState == FormWindowState.Maximized;
            Padding nextPad = isMax ? new Padding(0) : new Padding(3);
            if (!Padding.Equals(nextPad))
            {
                Padding = nextPad;
            }
            try
            {
                if (webView != null && webView.CoreWebView2 != null)
                {
                    string payload = isMax
                        ? "{\"type\":\"nyxium-winstate\",\"maximized\":true}"
                        : "{\"type\":\"nyxium-winstate\",\"maximized\":false}";
                    webView.CoreWebView2.PostWebMessageAsJson(payload);
                }
            }
            catch
            {
                // Ignore if WebView2 bridge is not ready yet
            }
        }

        private void ApplyTitleBarTheme(bool isDark)
        {
            try
            {
                BackColor = isDark ? Color.FromArgb(9, 9, 11) : Color.FromArgb(244, 244, 246);
                int useDark = isDark ? 1 : 0;
                if (DwmSetWindowAttribute(Handle, 20, ref useDark, 4) != 0)
                {
                    DwmSetWindowAttribute(Handle, 19, ref useDark, 4);
                }
            }
            catch
            {
                // Older Windows builds ignore DWM dark frame attributes
            }
        }

        private static bool IsAllowedLocalUri(string rawUri, int expectedPort)
        {
            if (string.IsNullOrEmpty(rawUri))
            {
                return false;
            }
            Uri uri;
            if (!Uri.TryCreate(rawUri, UriKind.Absolute, out uri))
            {
                return false;
            }
            return string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase)
                && string.Equals(uri.Host, "127.0.0.1", StringComparison.OrdinalIgnoreCase)
                && uri.Port == expectedPort;
        }

        private static bool? ExtractJsonBoolField(string json, string fieldName)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(fieldName))
            {
                return null;
            }
            string pattern = "\"" + Regex.Escape(fieldName) + "\"\\s*:\\s*\"?(true|false)\"?";
            Match match = Regex.Match(json, pattern, RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);
            if (!match.Success)
            {
                return null;
            }
            return string.Equals(match.Groups[1].Value, "true", StringComparison.OrdinalIgnoreCase);
        }

        private static string ExtractJsonStringField(string json, string fieldName)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(fieldName))
            {
                return null;
            }
            string pattern = "\"" + Regex.Escape(fieldName) + "\"\\s*:\\s*\"([^\"\\\\]+)\"";
            Match match = Regex.Match(json, pattern, RegexOptions.CultureInvariant);
            return match.Success ? match.Groups[1].Value : null;
        }

        private static void OpenExternalHttps(string rawUri)
        {
            if (string.IsNullOrEmpty(rawUri))
            {
                return;
            }
            Uri uri;
            if (!Uri.TryCreate(rawUri, UriKind.Absolute, out uri))
            {
                return;
            }
            if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
            {
                return;
            }
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = uri.AbsoluteUri;
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            catch
            {
                // Ignore shell launch failures for external URLs
            }
        }

        private void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            if (!IsAllowedLocalUri(e.Uri, uiPort))
            {
                e.Cancel = true;
                OpenExternalHttps(e.Uri);
            }
        }

        private void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            OpenExternalHttps(e.Uri);
        }

        private void HandleWindowAction(string action)
        {
            if (string.Equals(action, "drag", StringComparison.Ordinal))
            {
                BeginInvoke((MethodInvoker)delegate
                {
                    ReleaseCapture();
                    SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
                });
                return;
            }
            if (string.Equals(action, "minimize", StringComparison.Ordinal))
            {
                BeginInvoke((MethodInvoker)delegate
                {
                    WindowState = FormWindowState.Minimized;
                });
                return;
            }
            if (string.Equals(action, "toggle-maximize", StringComparison.Ordinal))
            {
                BeginInvoke((MethodInvoker)delegate
                {
                    WindowState = WindowState == FormWindowState.Maximized
                        ? FormWindowState.Normal
                        : FormWindowState.Maximized;
                });
                return;
            }
            if (string.Equals(action, "close", StringComparison.Ordinal))
            {
                BeginInvoke((MethodInvoker)delegate
                {
                    Close();
                });
                return;
            }
            if (string.Equals(action, "hide-to-tray", StringComparison.Ordinal))
            {
                HideToTray(true);
                return;
            }
            if (string.Equals(action, "quit", StringComparison.Ordinal))
            {
                QuitCompletely();
                return;
            }
            if (string.Equals(action, "restart-for-update", StringComparison.Ordinal))
            {
                explicitQuit = true;
                forceShutdownSidecarOnClose = true;
                BeginInvoke((MethodInvoker)delegate
                {
                    Close();
                });
            }
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                if (!IsAllowedLocalUri(e.Source, uiPort))
                {
                    return;
                }
                string json = e.WebMessageAsJson ?? "";
                string msgType = ExtractJsonStringField(json, "type");
                if (string.Equals(msgType, "nyxium-window", StringComparison.Ordinal))
                {
                    HandleWindowAction(ExtractJsonStringField(json, "action"));
                    return;
                }
                if (string.Equals(msgType, "nyxium-theme", StringComparison.Ordinal))
                {
                    string theme = ExtractJsonStringField(json, "theme");
                    bool isLight = string.Equals(theme, "light", StringComparison.Ordinal);
                    BeginInvoke((MethodInvoker)delegate
                    {
                        ApplyTitleBarTheme(!isLight);
                    });
                    return;
                }
                if (string.Equals(msgType, "nyxium-open-external", StringComparison.Ordinal))
                {
                    OpenExternalHttps(ExtractJsonStringField(json, "url"));
                    return;
                }
                if (string.Equals(msgType, "nyxium-tray", StringComparison.Ordinal))
                {
                    bool? minTray = ExtractJsonBoolField(json, "minimizeToTray");
                    if (minTray.HasValue)
                    {
                        minimizeToTray = minTray.Value;
                    }
                    bool? confExit = ExtractJsonBoolField(json, "confirmOnExit");
                    if (confExit.HasValue)
                    {
                        confirmOnExit = confExit.Value;
                    }
                }
            }
            catch
            {
                // Ignore malformed script messages
            }
        }

        protected override void OnVisibleChanged(EventArgs e)
        {
            base.OnVisibleChanged(e);
            if (Visible && !ShowInTaskbar)
            {
                ShowInTaskbar = true;
            }
        }

        private async void OnFormLoad(object sender, EventArgs e)
        {
            try
            {
                bool ready = await EnsureSidecarRunningAsync();
                if (!ready)
                {
                    MessageBox.Show(
                        this,
                        "Không thể khởi động máy chủ Nyxium Control Center (cổng " + uiPort + "). Hãy kiểm tra bun.exe và mã nguồn control_plane.",
                        "Nyxium Control Center",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    explicitQuit = true;
                    Close();
                    return;
                }

                string webViewUserData = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Nyxium",
                    "ManagerWebView2"
                );
                Directory.CreateDirectory(webViewUserData);

                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, webViewUserData);
                await webView.EnsureCoreWebView2Async(env);

                string devToolsFlag = Environment.GetEnvironmentVariable("NYXIUM_MANAGER_DEVTOOLS");
                bool allowDevTools = string.Equals(devToolsFlag, "1", StringComparison.Ordinal);
                webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = allowDevTools;
                webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                webView.CoreWebView2.Settings.AreDevToolsEnabled = allowDevTools;
                webView.CoreWebView2.Settings.AreDefaultScriptDialogsEnabled = true;
                webView.CoreWebView2.NavigationStarting += OnNavigationStarting;
                webView.CoreWebView2.NewWindowRequested += OnNewWindowRequested;
                webView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;

                webView.Source = new Uri(appUrl);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    this,
                    "Lỗi khởi tạo WebView2 Desktop App: " + ex.Message,
                    "Nyxium Control Center",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                explicitQuit = true;
                Close();
            }
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            bool disableTrayClose = string.Equals(
                Environment.GetEnvironmentVariable("NYXIUM_DISABLE_TRAY_CLOSE"),
                "1",
                StringComparison.Ordinal
            );
            if (!explicitQuit && !forceShutdownSidecarOnClose && !disableTrayClose && minimizeToTray && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                HideToTray(true);
                return;
            }

            try
            {
                if (trayIcon != null)
                {
                    trayIcon.Visible = false;
                    trayIcon.Dispose();
                }
                if (trayMenu != null)
                {
                    trayMenu.Dispose();
                }
            }
            catch
            {
                // Ignore tray disposal errors during exit
            }

            try
            {
                if (ownedSidecar == null || ownedSidecar.HasExited)
                {
                    return;
                }
                int activeProfiles = forceShutdownSidecarOnClose ? 0 : QueryRunningProfilesCount();
                if (activeProfiles == 0)
                {
                    ownedSidecar.Kill();
                }
            }
            catch
            {
                // Never block window exit on shutdown cleanup
            }
        }

        private int QueryRunningProfilesCount()
        {
            try
            {
                string body = HttpGetText(healthUrl, 800);
                if (string.IsNullOrEmpty(body))
                {
                    return 0;
                }
                Match m = Regex.Match(body, "\"runningCount\"\\s*:\\s*(\\d+)");
                if (m.Success)
                {
                    int parsed;
                    if (int.TryParse(m.Groups[1].Value, out parsed))
                    {
                        return parsed;
                    }
                }
            }
            catch
            {
                // Sidecar unresponsive during close
            }
            return 0;
        }

        private static string HttpGetText(string url, int timeoutMs)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "GET";
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            {
                if ((int)resp.StatusCode != 200)
                {
                    return null;
                }
                using (Stream stream = resp.GetResponseStream())
                {
                    if (stream == null)
                    {
                        return "";
                    }
                    using (StreamReader reader = new StreamReader(stream))
                    {
                        return reader.ReadToEnd();
                    }
                }
            }
        }

        private static bool ProbeHealth(string url)
        {
            try
            {
                string text = HttpGetText(url, 650);
                return text != null && text.IndexOf("\"ok\":true", StringComparison.OrdinalIgnoreCase) >= 0;
            }
            catch
            {
                return false;
            }
        }

        private static string ResolveRepoRoot()
        {
            string envRoot = Environment.GetEnvironmentVariable("NYXIUM_REPO_ROOT");
            if (!string.IsNullOrEmpty(envRoot) && File.Exists(Path.Combine(envRoot, "control_plane\\src\\ui\\server.ts")))
            {
                return envRoot;
            }

            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string sibling = Path.GetFullPath(Path.Combine(baseDir, "..\\nyxium-browser"));
            if (File.Exists(Path.Combine(sibling, "control_plane\\src\\ui\\server.ts")))
            {
                return sibling;
            }

            string probe = Path.GetFullPath(baseDir);
            for (int depth = 0; depth <= 3 && !string.IsNullOrEmpty(probe); depth += 1)
            {
                if (File.Exists(Path.Combine(probe, "control_plane\\src\\ui\\server.ts")))
                {
                    return probe;
                }
                DirectoryInfo parent = Directory.GetParent(probe);
                probe = parent != null ? parent.FullName : null;
            }

            return null;
        }

        private static string ResolveBunExecutable()
        {
            string envBun = Environment.GetEnvironmentVariable("NYXIUM_BUN_PATH");
            if (!string.IsNullOrEmpty(envBun) && File.Exists(envBun))
            {
                return envBun;
            }

            string userBun = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                ".bun\\bin\\bun.exe"
            );
            if (File.Exists(userBun))
            {
                return userBun;
            }

            string pathVar = Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] dirs = pathVar.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
            foreach (string dir in dirs)
            {
                try
                {
                    string candidate = Path.Combine(dir.Trim(), "bun.exe");
                    if (File.Exists(candidate))
                    {
                        return candidate;
                    }
                }
                catch
                {
                    // Skip invalid PATH entry
                }
            }

            return null;
        }

        private async Task<bool> EnsureSidecarRunningAsync()
        {
            if (await Task.Run(delegate { return ProbeHealth(healthUrl); }))
            {
                return true;
            }

            string repoRoot = ResolveRepoRoot();
            string bunExe = ResolveBunExecutable();
            if (string.IsNullOrEmpty(repoRoot) || string.IsNullOrEmpty(bunExe))
            {
                return false;
            }

            string serverScript = Path.Combine(repoRoot, "control_plane\\src\\ui\\server.ts").TrimEnd('\\');
            if (serverScript.IndexOf('"') >= 0 || !File.Exists(serverScript))
            {
                return false;
            }
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = bunExe;
            psi.Arguments = string.Format("run \"{0}\"", serverScript);
            psi.WorkingDirectory = repoRoot;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            psi.EnvironmentVariables["NYXIUM_UI_PORT"] = uiPort.ToString();
            psi.EnvironmentVariables["NYXIUM_MANAGER_EXE"] = Application.ExecutablePath;
            psi.EnvironmentVariables["NYXIUM_MANAGER_PID"] = Process.GetCurrentProcess().Id.ToString();

            ownedSidecar = Process.Start(psi);

            for (int i = 0; i < 60; i += 1)
            {
                await Task.Delay(250);
                if (await Task.Run(delegate { return ProbeHealth(healthUrl); }))
                {
                    return true;
                }
                if (ownedSidecar != null && ownedSidecar.HasExited)
                {
                    return false;
                }
            }

            return false;
        }

        private static void EnableDpiAwareness()
        {
            try
            {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                if (SetProcessDpiAwarenessContext((IntPtr)(-4)))
                {
                    return;
                }
            }
            catch
            {
                // Fallback on older Windows releases
            }
            try
            {
                SetProcessDPIAware();
            }
            catch
            {
                // Ignore if unsupported
            }
        }

        [STAThread]
        internal static void Main()
        {
            bool createdNew;
            using (Mutex instanceMutex = new Mutex(true, "Local\\NyxiumControlCenterDesktopHost", out createdNew))
            {
                if (!createdNew)
                {
                    IntPtr existingHwnd = FindWindow(null, "Nyxium Control Center");
                    if (existingHwnd != IntPtr.Zero)
                    {
                        ShowWindow(existingHwnd, 9);
                        SetForegroundWindow(existingHwnd);
                    }
                    return;
                }

                EnableDpiAwareness();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                int port = 43180;
                string rawPort = Environment.GetEnvironmentVariable("NYXIUM_UI_PORT");
                int parsedPort;
                if (!string.IsNullOrEmpty(rawPort) && int.TryParse(rawPort, out parsedPort) && parsedPort >= 1 && parsedPort <= 65535)
                {
                    port = parsedPort;
                }

                using (MainWindow win = new MainWindow(port))
                {
                    Application.Run(win);
                }
            }
        }
    }
}
