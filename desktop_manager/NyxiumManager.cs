using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace NyxiumManager
{
    internal sealed class StartupOverlayPanel : Control
    {
        private const int WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCAPTION = 2;

        private const int SNAP_FULL_MS = 60;
        private const int HOLD_READY_MS = 140;
        private const int FADE_OUT_MS = 180;

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        private readonly Form ownerForm;
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly System.Windows.Forms.Timer animTimer;
        private readonly Bitmap brandBitmap;
        private readonly string uiFontFamily;
        private readonly string monoFontFamily;

        private double displayProgress;
        private double targetProgress = 0.08;
        private double finishStartProgress;
        private long lastTickMs;
        private bool finishing;
        private bool finishedNotified;
        private long finishStartMs;
        private float contentAlpha = 1f;
        private bool hasError;
        private string statusLabel = "Đang bật máy chủ";

        private Rectangle minBtnRect;
        private Rectangle closeBtnRect;
        private int hoveredButton = -1; // 0 = minimize, 1 = close

        internal event EventHandler FadeCompleted;
        internal event EventHandler CloseRequested;

        internal StartupOverlayPanel(Form owner)
        {
            ownerForm = owner;

            SetStyle(
                ControlStyles.AllPaintingInWmPaint
                | ControlStyles.UserPaint
                | ControlStyles.OptimizedDoubleBuffer
                | ControlStyles.ResizeRedraw,
                true
            );
            DoubleBuffered = true;
            BackColor = Color.FromArgb(0, 0, 0);
            TabStop = false;

            uiFontFamily = PickFontFamily(new string[] { "Inter", "Segoe UI Variable Text", "Segoe UI" });
            monoFontFamily = PickFontFamily(new string[] { "Cascadia Mono", "Consolas", "Courier New" });
            brandBitmap = LoadHighResBrandBitmap();

            animTimer = new System.Windows.Forms.Timer();
            animTimer.Interval = 16;
            animTimer.Tick += OnAnimTick;
            animTimer.Start();
        }

        private static string PickFontFamily(string[] candidates)
        {
            try
            {
                using (InstalledFontCollection fonts = new InstalledFontCollection())
                {
                    for (int i = 0; i < candidates.Length; i += 1)
                    {
                        for (int j = 0; j < fonts.Families.Length; j += 1)
                        {
                            if (string.Equals(fonts.Families[j].Name, candidates[i], StringComparison.OrdinalIgnoreCase))
                            {
                                return fonts.Families[j].Name;
                            }
                        }
                    }
                }
            }
            catch
            {
                // Fallback to system default
            }
            return candidates[candidates.Length - 1];
        }

        private static Bitmap LoadHighResBrandBitmap()
        {
            try
            {
                string icoPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "nyxium.ico");
                if (File.Exists(icoPath))
                {
                    byte[] ico = File.ReadAllBytes(icoPath);
                    if (ico.Length >= 6 && ico[0] == 0 && ico[1] == 0 && ico[2] == 1 && ico[3] == 0)
                    {
                        int count = BitConverter.ToUInt16(ico, 4);
                        int bestWidth = -1;
                        byte[] bestPng = null;
                        for (int i = 0; i < count && (6 + (i + 1) * 16) <= ico.Length; i += 1)
                        {
                            int dir = 6 + i * 16;
                            int width = ico[dir] == 0 ? 256 : ico[dir];
                            uint size = BitConverter.ToUInt32(ico, dir + 8);
                            uint offset = BitConverter.ToUInt32(ico, dir + 12);
                            if (size >= 8 && (ulong)offset + (ulong)size <= (ulong)ico.Length)
                            {
                                bool isPng = ico[offset] == 0x89
                                    && ico[offset + 1] == 0x50
                                    && ico[offset + 2] == 0x4E
                                    && ico[offset + 3] == 0x47;
                                if (isPng && width > bestWidth)
                                {
                                    bestWidth = width;
                                    bestPng = new byte[size];
                                    Buffer.BlockCopy(ico, (int)offset, bestPng, 0, (int)size);
                                }
                            }
                        }
                        if (bestPng != null)
                        {
                            using (MemoryStream ms = new MemoryStream(bestPng))
                            using (Image decoded = Image.FromStream(ms))
                            {
                                return new Bitmap(decoded);
                            }
                        }
                    }
                }
            }
            catch
            {
                // Fall back to executable associated icon
            }

            try
            {
                using (Icon associated = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
                {
                    if (associated != null)
                    {
                        return associated.ToBitmap();
                    }
                }
            }
            catch
            {
                // Return null if unavailable
            }
            return null;
        }

        internal void SetStatus(double nextProgressTarget, string nextStatusText, bool isError)
        {
            if (nextProgressTarget > targetProgress)
            {
                targetProgress = Math.Min(1.0, nextProgressTarget);
            }
            if (!string.IsNullOrEmpty(nextStatusText))
            {
                statusLabel = nextStatusText;
            }
            if (isError)
            {
                hasError = true;
            }
            Invalidate();
        }

        internal void BeginFadeOut()
        {
            if (finishing)
            {
                return;
            }
            finishStartProgress = Math.Max(0.0, Math.Min(1.0, displayProgress));
            targetProgress = 1.0;
            statusLabel = "Sẵn sàng";
            finishing = true;
            finishStartMs = clock.ElapsedMilliseconds;
            Invalidate();
        }

        private void OnAnimTick(object sender, EventArgs e)
        {
            long nowMs = clock.ElapsedMilliseconds;
            double dt = Math.Max(0.008, Math.Min(0.050, (nowMs - lastTickMs) / 1000.0));
            lastTickMs = nowMs;

            if (finishing)
            {
                long elapsedSinceFinish = nowMs - finishStartMs;
                if (elapsedSinceFinish < SNAP_FULL_MS)
                {
                    double p = Math.Min(1.0, (double)elapsedSinceFinish / (double)SNAP_FULL_MS);
                    double invP = 1.0 - p;
                    double easedP = 1.0 - (invP * invP * invP);
                    displayProgress = finishStartProgress + (1.0 - finishStartProgress) * easedP;
                    contentAlpha = 1f;
                }
                else if (elapsedSinceFinish < SNAP_FULL_MS + HOLD_READY_MS)
                {
                    displayProgress = 1.0;
                    contentAlpha = 1f;
                }
                else
                {
                    displayProgress = 1.0;
                    float t = Math.Min(1f, (float)(elapsedSinceFinish - SNAP_FULL_MS - HOLD_READY_MS) / (float)FADE_OUT_MS);
                    float inv = 1f - t;
                    float eased = 1f - (inv * inv * inv);
                    contentAlpha = Math.Max(0f, 1f - eased);
                    if (t >= 1f && !finishedNotified)
                    {
                        finishedNotified = true;
                        animTimer.Stop();
                        EventHandler handler = FadeCompleted;
                        if (handler != null)
                        {
                            handler(this, EventArgs.Empty);
                        }
                        return;
                    }
                }
            }
            else
            {
                double lerpFactor = 1.0 - Math.Exp(-7.5 * dt);
                displayProgress += (targetProgress - displayProgress) * lerpFactor;
                if (Math.Abs(targetProgress - displayProgress) < 0.001)
                {
                    displayProgress = targetProgress;
                }
            }

            Invalidate();
        }

        private static GraphicsPath CreateRoundedRect(RectangleF bounds, float radius)
        {
            GraphicsPath path = new GraphicsPath();
            float d = Math.Max(0.1f, Math.Min(radius * 2f, Math.Min(bounds.Width, bounds.Height)));
            path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        private static Color FadeColor(Color color, float alphaScale)
        {
            int a = (int)Math.Round(color.A * Math.Max(0f, Math.Min(1f, alphaScale)));
            return Color.FromArgb(a, color.R, color.G, color.B);
        }

        private static string FormatElapsedSeconds(long ms)
        {
            double sec = Math.Max(0.0, ms / 1000.0);
            return sec.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + "s";
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            int nextHover = -1;
            if (closeBtnRect.Contains(e.Location))
            {
                nextHover = 1;
            }
            else if (minBtnRect.Contains(e.Location))
            {
                nextHover = 0;
            }
            if (nextHover != hoveredButton)
            {
                hoveredButton = nextHover;
                Cursor = hoveredButton >= 0 ? Cursors.Hand : Cursors.Default;
                Invalidate(minBtnRect);
                Invalidate(closeBtnRect);
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (hoveredButton != -1)
            {
                hoveredButton = -1;
                Cursor = Cursors.Default;
                Invalidate(minBtnRect);
                Invalidate(closeBtnRect);
            }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left)
            {
                return;
            }
            if (closeBtnRect.Contains(e.Location) || minBtnRect.Contains(e.Location))
            {
                return;
            }
            if (ownerForm != null && !ownerForm.IsDisposed)
            {
                ReleaseCapture();
                SendMessage(ownerForm.Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button != MouseButtons.Left || ownerForm == null || ownerForm.IsDisposed)
            {
                return;
            }
            if (minBtnRect.Contains(e.Location))
            {
                ownerForm.WindowState = FormWindowState.Minimized;
            }
            else if (closeBtnRect.Contains(e.Location))
            {
                EventHandler handler = CloseRequested;
                if (handler != null)
                {
                    handler(this, EventArgs.Empty);
                }
                else
                {
                    ownerForm.Close();
                }
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Color.FromArgb(0, 0, 0));
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;

            float scale = g.DpiX / 96f;
            if (scale < 0.75f) scale = 1f;

            int topBarH = (int)Math.Round(36f * scale);
            int btnW = (int)Math.Round(44f * scale);
            closeBtnRect = new Rectangle(Width - btnW, 0, btnW, topBarH);
            minBtnRect = new Rectangle(Width - btnW * 2, 0, btnW, topBarH);

            float a = contentAlpha;
            if (a <= 0.01f)
            {
                return;
            }

            DrawWindowControls(g, scale, a);

            // Minimalist vertical stack directly on OLED #000000 canvas (no card box, no checklist)
            float tileSize = 52f * scale;
            float gapLogoTitle = 16f * scale;
            float titleH = 28f * scale;
            float gapTitleRail = 20f * scale;
            float railH = Math.Max(2f, 2f * scale);
            float railW = Math.Min(Math.Max(160f * scale, Width - 64f * scale), 220f * scale);
            float gapRailStatus = 12f * scale;
            float statusH = 20f * scale;

            float totalH = tileSize + gapLogoTitle + titleH + gapTitleRail + railH + gapRailStatus + statusH;
            float startY = (float)Math.Floor((Height - totalH) / 2f - 8f * scale);
            if (startY < topBarH + 24f * scale) startY = topBarH + 24f * scale;
            float centerX = Width / 2f;

            // 1. Flat off-white rounded logo tile (52x52, r=12) + crisp Nyxium pig mark
            float tileX = (float)Math.Floor(centerX - tileSize / 2f);
            RectangleF tileRect = new RectangleF(tileX, startY, tileSize, tileSize);
            using (GraphicsPath tilePath = CreateRoundedRect(tileRect, 12f * scale))
            using (SolidBrush tileBg = new SolidBrush(FadeColor(Color.FromArgb(255, 244, 245, 247), a)))
            {
                g.FillPath(tileBg, tilePath);
            }
            if (brandBitmap != null)
            {
                float imgPad = 5f * scale;
                RectangleF imgRect = new RectangleF(tileX + imgPad, startY + imgPad, tileSize - imgPad * 2f, tileSize - imgPad * 2f);
                if (a >= 0.99f)
                {
                    g.DrawImage(brandBitmap, imgRect);
                }
                else
                {
                    ColorMatrix cm = new ColorMatrix();
                    cm.Matrix33 = a;
                    using (ImageAttributes ia = new ImageAttributes())
                    {
                        ia.SetColorMatrix(cm, ColorMatrixFlag.Default, ColorAdjustType.Bitmap);
                        Rectangle dest = Rectangle.Round(imgRect);
                        g.DrawImage(brandBitmap, dest, 0, 0, brandBitmap.Width, brandBitmap.Height, GraphicsUnit.Pixel, ia);
                    }
                }
            }

            float curY = startY + tileSize + gapLogoTitle;

            // 2. Centered wordmark (quiet regular weight, no heavy bold jump)
            using (Font titleFont = new Font(uiFontFamily, 14.5f, FontStyle.Regular, GraphicsUnit.Point))
            using (SolidBrush inkBrush = new SolidBrush(FadeColor(Color.FromArgb(255, 226, 228, 234), a)))
            using (StringFormat centerFmt = new StringFormat())
            {
                centerFmt.Alignment = StringAlignment.Center;
                centerFmt.LineAlignment = StringAlignment.Center;
                RectangleF titleRect = new RectangleF(0f, curY, Width, titleH);
                g.DrawString("Nyxium", titleFont, inkBrush, titleRect, centerFmt);
            }

            curY += titleH + gapTitleRail;

            // 3. Signature 2px x 220px progress rail (single #5282d6 accent)
            float railX = (float)Math.Floor(centerX - railW / 2f);
            RectangleF railRect = new RectangleF(railX, curY, railW, railH);
            using (GraphicsPath railPath = CreateRoundedRect(railRect, railH / 2f))
            using (SolidBrush trackBrush = new SolidBrush(FadeColor(Color.FromArgb(26, 255, 255, 255), a)))
            {
                g.FillPath(trackBrush, railPath);
            }

            Color barColor = hasError ? Color.FromArgb(255, 217, 83, 76) : Color.FromArgb(255, 82, 130, 214);
            float fillW = Math.Max(railH, (float)(railW * Math.Max(0.02, Math.Min(1.0, displayProgress))));
            RectangleF fillRect = new RectangleF(railX, curY, fillW, railH);
            using (GraphicsPath fillPath = CreateRoundedRect(fillRect, railH / 2f))
            using (SolidBrush fillBrush = new SolidBrush(FadeColor(barColor, a)))
            {
                g.FillPath(fillBrush, fillPath);
            }

            if (!finishing && !hasError)
            {
                double cycle = (clock.ElapsedMilliseconds % 1500L) / 1500.0;
                float pulseW = 48f * scale;
                float pulseStart = railX + (float)((railW + pulseW) * cycle) - pulseW;
                float clipLeft = Math.Max(railX, pulseStart);
                float clipRight = Math.Min(railX + railW, pulseStart + pulseW);
                if (clipRight > clipLeft)
                {
                    RectangleF glintRect = new RectangleF(clipLeft, curY, clipRight - clipLeft, railH);
                    using (GraphicsPath glintPath = CreateRoundedRect(glintRect, railH / 2f))
                    using (SolidBrush glintBrush = new SolidBrush(FadeColor(Color.FromArgb(140, 154, 185, 238), a)))
                    {
                        g.FillPath(glintBrush, glintPath);
                    }
                }
            }

            curY += railH + gapRailStatus;

            // 4. Single tabular mono status line with real elapsed time
            long displayMs = finishing ? finishStartMs : clock.ElapsedMilliseconds;
            string lineText = statusLabel + " · " + FormatElapsedSeconds(displayMs);
            Color lineColor = hasError
                ? Color.FromArgb(255, 233, 149, 144)
                : (finishing ? Color.FromArgb(255, 114, 207, 167) : Color.FromArgb(255, 124, 129, 143));

            using (Font statusFont = new Font(monoFontFamily, 8.25f, FontStyle.Regular, GraphicsUnit.Point))
            using (SolidBrush statusBrush = new SolidBrush(FadeColor(lineColor, a)))
            using (StringFormat centerFmt = new StringFormat())
            {
                centerFmt.Alignment = StringAlignment.Center;
                centerFmt.LineAlignment = StringAlignment.Center;
                RectangleF statusRect = new RectangleF(0f, curY, Width, statusH);
                g.DrawString(lineText, statusFont, statusBrush, statusRect, centerFmt);
            }
        }

        private void DrawWindowControls(Graphics g, float scale, float a)
        {
            if (hoveredButton == 0)
            {
                using (SolidBrush hb = new SolidBrush(FadeColor(Color.FromArgb(20, 255, 255, 255), a)))
                {
                    g.FillRectangle(hb, minBtnRect);
                }
            }
            else if (hoveredButton == 1)
            {
                using (SolidBrush hb = new SolidBrush(FadeColor(Color.FromArgb(62, 217, 83, 76), a)))
                {
                    g.FillRectangle(hb, closeBtnRect);
                }
            }

            float minCx = minBtnRect.X + minBtnRect.Width / 2f;
            float minCy = minBtnRect.Y + minBtnRect.Height / 2f;
            float half = 5f * scale;
            Color minCol = hoveredButton == 0 ? Color.FromArgb(255, 226, 228, 234) : Color.FromArgb(255, 124, 129, 143);
            using (Pen p = new Pen(FadeColor(minCol, a), 1.25f * scale))
            {
                g.DrawLine(p, minCx - half, minCy, minCx + half, minCy);
            }

            float clCx = closeBtnRect.X + closeBtnRect.Width / 2f;
            float clCy = closeBtnRect.Y + closeBtnRect.Height / 2f;
            Color clCol = hoveredButton == 1 ? Color.FromArgb(255, 242, 245, 251) : Color.FromArgb(255, 124, 129, 143);
            using (Pen p = new Pen(FadeColor(clCol, a), 1.25f * scale))
            {
                g.DrawLine(p, clCx - half, clCy - half, clCx + half, clCy + half);
                g.DrawLine(p, clCx + half, clCy - half, clCx - half, clCy + half);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                animTimer.Stop();
                animTimer.Dispose();
                if (brandBitmap != null)
                {
                    brandBitmap.Dispose();
                }
            }
            base.Dispose(disposing);
        }
    }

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
        private StartupOverlayPanel startupOverlay;
        private System.Windows.Forms.Timer revealFallbackTimer;
        private bool initialRevealStarted;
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
            BackColor = Color.FromArgb(0, 0, 0);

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
            webView.DefaultBackgroundColor = Color.FromArgb(0, 0, 0);
            webView.Visible = false;
            Controls.Add(webView);

            startupOverlay = new StartupOverlayPanel(this);
            startupOverlay.Dock = DockStyle.Fill;
            startupOverlay.FadeCompleted += OnStartupFadeCompleted;
            startupOverlay.CloseRequested += OnStartupCloseRequested;
            Controls.Add(startupOverlay);
            startupOverlay.BringToFront();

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
                BackColor = isDark
                    ? Color.FromArgb(0, 0, 0)
                    : Color.FromArgb(244, 244, 246);
                if (startupOverlay != null && !startupOverlay.IsDisposed && startupOverlay.Visible)
                {
                    BackColor = Color.FromArgb(0, 0, 0);
                }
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
                using (Process launched = Process.Start(psi))
                {
                }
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

        private void UpdateStartupStatus(double progressTarget, string statusText, bool isError)
        {
            if (startupOverlay != null && !startupOverlay.IsDisposed)
            {
                startupOverlay.SetStatus(progressTarget, statusText, isError);
            }
        }

        private void OnStartupCloseRequested(object sender, EventArgs e)
        {
            explicitQuit = true;
            forceShutdownSidecarOnClose = false;
            Close();
        }

        private void StartRevealHandover()
        {
            if (initialRevealStarted)
            {
                return;
            }
            initialRevealStarted = true;
            if (revealFallbackTimer != null)
            {
                revealFallbackTimer.Stop();
                revealFallbackTimer.Dispose();
                revealFallbackTimer = null;
            }
            if (startupOverlay != null && !startupOverlay.IsDisposed)
            {
                startupOverlay.BeginFadeOut();
            }
            else
            {
                webView.Visible = true;
            }
        }

        private void OnStartupFadeCompleted(object sender, EventArgs e)
        {
            if (IsDisposed)
            {
                return;
            }
            webView.Visible = true;
            webView.BringToFront();
            if (startupOverlay != null)
            {
                StartupOverlayPanel old = startupOverlay;
                startupOverlay = null;
                old.Visible = false;
                BeginInvoke((MethodInvoker)delegate
                {
                    if (!IsDisposed)
                    {
                        Controls.Remove(old);
                    }
                    old.Dispose();
                });
            }
        }

        private void OnInitialNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (webView != null && webView.CoreWebView2 != null)
            {
                webView.CoreWebView2.NavigationCompleted -= OnInitialNavigationCompleted;
            }
            UpdateStartupStatus(1.0, "Sẵn sàng", false);
            StartRevealHandover();
        }

        private async void OnFormLoad(object sender, EventArgs e)
        {
            try
            {
                UpdateStartupStatus(0.28, "Đang bật máy chủ", false);
                bool ready = await EnsureSidecarRunningAsync();
                if (IsDisposed || explicitQuit)
                {
                    return;
                }
                if (!ready)
                {
                    UpdateStartupStatus(0.28, "Không khởi động được", true);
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

                UpdateStartupStatus(0.62, "Đang nạp WebView2", false);
                string webViewUserData = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Nyxium",
                    "ManagerWebView2"
                );
                Directory.CreateDirectory(webViewUserData);

                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, webViewUserData);
                if (IsDisposed || explicitQuit)
                {
                    return;
                }
                await webView.EnsureCoreWebView2Async(env);
                if (IsDisposed || explicitQuit)
                {
                    return;
                }

                string devToolsFlag = Environment.GetEnvironmentVariable("NYXIUM_MANAGER_DEVTOOLS");
                bool allowDevTools = string.Equals(devToolsFlag, "1", StringComparison.Ordinal);
                webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = allowDevTools;
                webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                webView.CoreWebView2.Settings.AreDevToolsEnabled = allowDevTools;
                webView.CoreWebView2.Settings.AreDefaultScriptDialogsEnabled = true;
                webView.CoreWebView2.NavigationStarting += OnNavigationStarting;
                webView.CoreWebView2.NavigationCompleted += OnInitialNavigationCompleted;
                webView.CoreWebView2.NewWindowRequested += OnNewWindowRequested;
                webView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;

                UpdateStartupStatus(0.88, "Đang tải giao diện", false);
                revealFallbackTimer = new System.Windows.Forms.Timer();
                revealFallbackTimer.Interval = 6500;
                revealFallbackTimer.Tick += delegate
                {
                    StartRevealHandover();
                };
                revealFallbackTimer.Start();

                webView.Source = new Uri(appUrl);
            }
            catch (Exception ex)
            {
                if (IsDisposed || explicitQuit)
                {
                    return;
                }
                UpdateStartupStatus(0.62, "Lỗi WebView2", true);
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
                if (revealFallbackTimer != null)
                {
                    revealFallbackTimer.Stop();
                    revealFallbackTimer.Dispose();
                    revealFallbackTimer = null;
                }
                if (startupOverlay != null)
                {
                    startupOverlay.Dispose();
                    startupOverlay = null;
                }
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
                if (ownedSidecar == null)
                {
                    return;
                }
                if (!ownedSidecar.HasExited)
                {
                    int activeProfiles = forceShutdownSidecarOnClose ? 0 : QueryRunningProfilesCount();
                    if (activeProfiles == 0)
                    {
                        ownedSidecar.Kill();
                    }
                }
                ownedSidecar.Dispose();
                ownedSidecar = null;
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

            if (IsDisposed || explicitQuit)
            {
                return false;
            }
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
