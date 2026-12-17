import AVFoundation
import SwiftUI
import UIKit

/// Decoupled QR scanner controller interface enabling deterministic Simulator operation without physical camera hardware.
@MainActor
public protocol QrScannerControlling: AnyObject {
    var isCameraAvailable: Bool { get }
    var captureSession: AVCaptureSession? { get }
    @discardableResult
    func startScanning(onCodeDetected: @escaping @MainActor (String) -> Void) -> AVCaptureSession?
    func stopScanning()
}

/// Thread-safe holder isolating `AVCaptureSession` start/stop calls onto a dedicated serial queue under Swift 6.
private final class SendableCaptureSessionBox: @unchecked Sendable {
    let session: AVCaptureSession
    private let queue = DispatchQueue(label: "com.nyxium.browser.qr-scanner")

    init(_ session: AVCaptureSession) {
        self.session = session
    }

    func startRunning() {
        queue.async {
            if !self.session.isRunning {
                self.session.startRunning()
            }
        }
    }

    func stopRunning() {
        queue.async {
            if self.session.isRunning {
                self.session.stopRunning()
            }
        }
    }
}

/// Production `AVCaptureSession` QR reader used on physical iOS devices with camera permission.
@MainActor
public final class SystemQrScannerController: NSObject, QrScannerControlling, AVCaptureMetadataOutputObjectsDelegate {
    public var isCameraAvailable: Bool {
        AVCaptureDevice.default(for: .video) != nil
    }

    public var captureSession: AVCaptureSession? {
        sessionBox?.session
    }
    private var sessionBox: SendableCaptureSessionBox?
    private var onCodeDetected: (@MainActor (String) -> Void)?
    private var hasEmittedCode = false

    public override init() {
        super.init()
    }

    @discardableResult
    public func startScanning(onCodeDetected: @escaping @MainActor (String) -> Void) -> AVCaptureSession? {
        self.onCodeDetected = onCodeDetected
        self.hasEmittedCode = false

        guard isCameraAvailable else { return nil }
        let authStatus = AVCaptureDevice.authorizationStatus(for: .video)
        if authStatus == .denied || authStatus == .restricted {
            return nil
        }

        if let sessionBox {
            sessionBox.startRunning()
            return sessionBox.session
        }

        let session = AVCaptureSession()
        guard let videoDevice = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: videoDevice),
              session.canAddInput(input) else {
            return nil
        }
        session.addInput(input)

        let metadataOutput = AVCaptureMetadataOutput()
        guard session.canAddOutput(metadataOutput) else {
            return nil
        }
        session.addOutput(metadataOutput)
        metadataOutput.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
        metadataOutput.metadataObjectTypes = [.qr]

        let box = SendableCaptureSessionBox(session)
        sessionBox = box
        box.startRunning()
        return session
    }

    public func stopScanning() {
        onCodeDetected = nil
        sessionBox?.stopRunning()
    }

    nonisolated public func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard let readable = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
              let stringValue = readable.stringValue,
              !stringValue.isEmpty else {
            return
        }
        Task { @MainActor [weak self] in
            guard let self, !self.hasEmittedCode else { return }
            self.hasEmittedCode = true
            let callback = self.onCodeDetected
            self.stopScanning()
            callback?(stringValue)
        }
    }
}

/// Sheet allowing QR scan on device OR pasting `nyxium://import?...` / encrypted `.nyxpack` JSON directly.
struct QrScannerSheet: View {
    @Bindable var coordinator: ProfileSessionCoordinator
    @Environment(\.dismiss) private var dismiss

    @State private var scannerController = SystemQrScannerController()
    @State private var previewSession: AVCaptureSession?
    @State private var rawInput: String = ""
    @State private var passphrase: String = ""
    @State private var rawKeyInput: String = ""
    @State private var isImporting: Bool = false
    @State private var errorMessage: String?

    private var looksLikePassphrasePack: Bool {
        let trimmed = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.hasPrefix("{") && trimmed.contains("pbkdf2-sha256")
    }

    private var looksLikeLanUri: Bool {
        rawInput.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().hasPrefix("nyxium://")
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    scannerPreviewCard

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Dữ liệu nhập thủ công")
                            .font(NyxiumType.sectionHeader)
                            .foregroundStyle(NyxiumTheme.muted)
                            .padding(.horizontal, 4)

                        VStack(alignment: .leading, spacing: 12) {
                            Text("Hỗ trợ liên kết nyxium://import?... hoặc JSON gói .nyxpack mã hóa AES-256-GCM.")
                                .font(NyxiumType.subtitle)
                                .foregroundStyle(NyxiumTheme.muted)

                            TextEditor(text: $rawInput)
                                .font(NyxiumType.subtitle.monospaced())
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled(true)
                                .frame(minHeight: 100)
                                .padding(10)
                                .background(
                                    NyxiumTheme.surfaceSunken,
                                    in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                                )

                            if looksLikePassphrasePack || !passphrase.isEmpty {
                                SecureField("Mật khẩu giải mã .nyxpack (PBKDF2)", text: $passphrase)
                                    .font(NyxiumType.body)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled(true)
                                    .padding(12)
                                    .background(
                                        NyxiumTheme.surfaceSunken,
                                        in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                                    )
                            }

                            if (!looksLikeLanUri && !looksLikePassphrasePack) || !rawKeyInput.isEmpty {
                                TextField("Khóa raw Base64URL (nếu không đặt mật khẩu)", text: $rawKeyInput)
                                    .font(NyxiumType.subtitle.monospaced())
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled(true)
                                    .padding(12)
                                    .background(
                                        NyxiumTheme.surfaceSunken,
                                        in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                                    )
                            }

                            VStack(spacing: 10) {
                                Button {
                                    Task { await executeImport(input: rawInput) }
                                } label: {
                                    HStack(spacing: 8) {
                                        if isImporting {
                                            ProgressView()
                                                .controlSize(.small)
                                                .tint(Color.white)
                                        } else {
                                            Image(systemName: "arrow.down.doc")
                                                .font(.system(size: 16, weight: .medium))
                                        }
                                        Text(isImporting ? "Đang nhập hồ sơ..." : "Nhập hồ sơ")
                                            .font(.system(size: 16, weight: .semibold))
                                    }
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 48)
                                    .background(
                                        NyxiumTheme.accentFill,
                                        in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                                    )
                                    .foregroundStyle(Color.white)
                                }
                                .buttonStyle(.plain)
                                .disabled(isImporting || rawInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                                Button {
                                    if let pasted = UIPasteboard.general.string {
                                        rawInput = pasted
                                        NyxiumHaptics.impact(.light)
                                    }
                                } label: {
                                    Label("Dán từ Clipboard", systemImage: "doc.on.clipboard")
                                        .font(.system(size: 15, weight: .medium))
                                        .frame(maxWidth: .infinity)
                                        .frame(height: 44)
                                        .background(
                                            NyxiumTheme.ctl,
                                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                                        )
                                        .foregroundStyle(NyxiumTheme.ink)
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(.top, 4)
                        }
                        .padding(16)
                        .background(
                            NyxiumTheme.surface,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusLG, style: .continuous)
                        )
                    }

                    if let errorMessage, !errorMessage.isEmpty {
                        HStack(spacing: 8) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .font(.system(size: 14))
                            Text(errorMessage)
                                .font(NyxiumType.subtitle)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            NyxiumTheme.dangerSoft,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                        )
                        .foregroundStyle(NyxiumTheme.dangerInk)
                    }
                }
                .padding(16)
            }
            .background(NyxiumTheme.bg)
            .navigationTitle("Đồng bộ QR / .nyxpack")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Đóng") {
                        dismiss()
                    }
                }
            }
            .onAppear {
                previewSession = scannerController.startScanning { detectedCode in
                    rawInput = detectedCode
                    Task { await executeImport(input: detectedCode) }
                }
            }
            .onDisappear {
                scannerController.stopScanning()
                previewSession = nil
            }
        }
    }

    @ViewBuilder
    private var scannerPreviewCard: some View {
        if scannerController.isCameraAvailable, let session = previewSession {
            QrCameraPreviewView(session: session)
                .frame(height: 220)
                .clipShape(RoundedRectangle(cornerRadius: NyxiumTheme.radiusLG, style: .continuous))
        } else {
            VStack(spacing: 10) {
                Image(systemName: "qrcode.viewfinder")
                    .font(.system(size: 32, weight: .light))
                    .foregroundStyle(NyxiumTheme.accent)
                Text("Camera không khả dụng")
                    .font(NyxiumType.rowTitle)
                    .foregroundStyle(NyxiumTheme.ink)
                Text("Hãy dán liên kết nyxium://import?... hoặc nội dung tệp .nyxpack vào ô bên dưới.")
                    .font(NyxiumType.subtitle)
                    .foregroundStyle(NyxiumTheme.muted)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 28)
            .padding(.horizontal, 20)
            .background(
                NyxiumTheme.surface,
                in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusLG, style: .continuous)
            )
        }
    }

    private func executeImport(input: String) async {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        errorMessage = nil
        isImporting = true
        defer { isImporting = false }

        do {
            let payload: NyxPackPayload
            if trimmed.lowercased().hasPrefix("nyxium://") {
                payload = try await LanTransferReceiver.importFromShareURI(trimmed)
            } else if let data = trimmed.data(using: .utf8) {
                let pass = passphrase.isEmpty ? nil : passphrase
                let rawKey = NyxPackCrypto.decodeBase64Flexible(rawKeyInput)
                payload = try NyxPackCrypto.decryptAuto(data, keyData: rawKey, passphrase: pass)
            } else {
                throw NyxPackCryptoError.invalidEnvelope("Không đọc được nội dung đầu vào.")
            }

            let imported = try await coordinator.importNyxPackPayload(payload)
            await coordinator.switchProfile(to: imported.id)
            NyxiumHaptics.notify(.success)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
            NyxiumHaptics.notify(.error)
        }
    }
}

/// Lightweight `AVCaptureVideoPreviewLayer` UIKit host for live QR scanning on device.
@MainActor
private struct QrCameraPreviewView: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> PreviewUIView {
        let view = PreviewUIView()
        if let previewLayer = view.layer as? AVCaptureVideoPreviewLayer {
            previewLayer.session = session
            previewLayer.videoGravity = .resizeAspectFill
        }
        return view
    }

    func updateUIView(_ uiView: PreviewUIView, context: Context) {
        if let previewLayer = uiView.layer as? AVCaptureVideoPreviewLayer,
           previewLayer.session !== session {
            previewLayer.session = session
        }
    }

    @MainActor
    final class PreviewUIView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    }
}
