import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  AppPreferences,
  LoginStatus,
  ReleaseAsset,
  UpdateInfo,
  UpdatePlatform,
} from "@zerotohero/shared";
import {
  checkForUpdates as checkSharedUpdates,
  formatFileSize,
  resolveUpdatePlatform,
} from "@zerotohero/shared";
import DeskDialog from "./DeskDialog";
import { api } from "./api";
import { loadPreferences, savePreferences } from "./preferences";
import { Icon } from "./components";

export function EditProfile({
  login,
  onClose,
}: {
  login: LoginStatus | null | undefined;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<AppPreferences | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    void loadPreferences()
      .then(setDraft)
      .catch((e) => setError(String(e.message)));
  }, []);
  function change<K extends keyof AppPreferences>(
    key: K,
    value: AppPreferences[K],
  ) {
    setDraft((current) => current && { ...current, [key]: value });
  }
  function handleAvatarFile(file: File | null | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
      setError("Chỉ chấp nhận ảnh PNG, JPEG, WEBP hoặc GIF.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Dung lượng ảnh đại diện không được vượt quá 2MB.");
      return;
    }
    setError("");
    setReading(true);
    const reader = new FileReader();
    const invalidImage = () => {
      setReading(false);
      setError("Không đọc được ảnh đã chọn.");
    };
    reader.onload = () => {
      const data = reader.result;
      if (typeof data !== "string") return invalidImage();
      const image = new Image();
      image.onerror = invalidImage;
      image.onload = () => {
        change("avatarUrl", data);
        setReading(false);
      };
      image.src = data;
    };
    reader.onerror = invalidImage;
    reader.onabort = invalidImage;
    reader.readAsDataURL(file);
  }
  async function chooseFolder() {
    setError("");
    try {
      const selected = api.selectStudyFolder
        ? await api.selectStudyFolder()
        : null;
      if (selected) change("studyFolder", selected);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Không thể chọn thư mục lưu học phần.",
      );
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      await savePreferences(draft);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không lưu được thiết lập hồ sơ.",
      );
    } finally {
      setSaving(false);
    }
  }
  if (!draft) {
    return (
      <DeskDialog open title="Chỉnh sửa hồ sơ" onClose={onClose}>
        <div className="profile-update-status">
          <Icon name="refresh" className="animate-spin" />
          <p>Đang tải thiết lập...</p>
        </div>
      </DeskDialog>
    );
  }
  const fallbackInitial = (draft.displayName || login?.user?.username || "Z")
    .trim()[0]
    ?.toUpperCase();
  return (
    <DeskDialog open title="Chỉnh sửa hồ sơ" onClose={onClose}>
      <form onSubmit={submit} className="profile-editor">
        {error && (
          <div className="profile-error" role="alert">
            {error}
          </div>
        )}
        <fieldset disabled={saving}>
          <div className="profile-setting profile-avatar-editor">
            {draft.avatarUrl ? (
              <img
                src={draft.avatarUrl}
                alt="Ảnh đại diện"
                className="account-monogram"
              />
            ) : (
              <div className="account-monogram">{fallbackInitial}</div>
            )}
            <div>
              <strong>Ảnh đại diện</strong>
              <small>Ảnh vuông, tối đa 2MB. Lưu trực tiếp vào thiết lập.</small>
              <div>
                <label className="profile-upload">
                  <span>{reading ? "Đang đọc..." : "Tải ảnh mới"}</span>
                  <input
                    type="file"
                    disabled={reading}
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(e) => handleAvatarFile(e.target.files?.[0])}
                  />
                </label>
                {draft.avatarUrl && (
                  <button
                    type="button"
                    className="profile-text-button"
                    disabled={reading}
                    onClick={() => change("avatarUrl", "")}
                  >
                    Dùng chữ cái đầu
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="profile-setting profile-field">
            <label htmlFor="pref-display-name">
              <strong>Tên hiển thị</strong>
              <small>Tên xuất hiện trên góc học tập và lời chào trang chủ</small>
            </label>
            <input
              id="pref-display-name"
              type="text"
              value={draft.displayName}
              placeholder={login?.user?.username || "ZerotoHero"}
              onChange={(e) => change("displayName", e.target.value)}
              maxLength={40}
            />
          </div>
          <div className="profile-setting profile-field">
            <label htmlFor="pref-study-folder">
              <strong>Thư mục lưu học phần</strong>
              <small>Vị trí lưu trữ dữ liệu JSON thẻ học trên máy của bạn</small>
            </label>
            <div className="profile-folder">
              <input
                id="pref-study-folder"
                type="text"
                readOnly
                value={draft.studyFolder}
              />
              {api.selectStudyFolder && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={chooseFolder}
                >
                  Đổi thư mục
                </button>
              )}
            </div>
          </div>
          <div className="profile-setting">
            <label className="profile-toggle">
              <div>
                <strong>Tự động đồng bộ Quizlet</strong>
                <small>
                  Đồng bộ danh sách học phần gần đây mỗi khi khởi động ứng dụng
                </small>
              </div>
              <input
                type="checkbox"
                role="switch"
                aria-label="Tự động đồng bộ"
                className="profile-switch"
                checked={draft.autoSync}
                onChange={(e) => change("autoSync", e.target.checked)}
              />
            </label>
          </div>
          <div className="profile-setting">
            <label className="profile-toggle">
              <div>
                <strong>Tự động kiểm tra cập nhật</strong>
                <small>
                  Kiểm tra phiên bản mới từ GitHub Releases khi khởi chạy
                </small>
              </div>
              <input
                type="checkbox"
                role="switch"
                aria-label="Tự động kiểm tra cập nhật"
                className="profile-switch"
                checked={draft.autoUpdate}
                onChange={(e) => change("autoUpdate", e.target.checked)}
              />
            </label>
          </div>
        </fieldset>
        <div className="profile-dialog-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={onClose}
            disabled={saving}
          >
            Hủy
          </button>
          <button
            type="submit"
            className="primary-button"
            disabled={saving || reading}
          >
            {saving ? "Đang lưu..." : "Lưu thay đổi"}
          </button>
        </div>
      </form>
    </DeskDialog>
  );
}

let automaticCheck: Promise<UpdateInfo> | undefined;

function renderFormattedText(text: string): ReactNode {
  const parts = text.split(/(\*\*.*?\*\*|`.*?`)/);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={i} className="update-code-tag">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function ReleaseNotesView({ markdown }: { markdown: string }) {
  if (!markdown)
    return <p style={{ color: "var(--soft)" }}>Không có ghi chú phát hành.</p>;
  const lines = markdown.split(/\r?\n/);
  const elements: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (key: number) => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`ul-${key}`} className="update-notes-list">
          {listItems.map((item, idx) => (
            <li key={idx}>{renderFormattedText(item)}</li>
          ))}
        </ul>,
      );
      listItems = [];
    }
  };

  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList(i);
      return;
    }
    if (trimmed.startsWith("### ")) {
      flushList(i);
      elements.push(
        <h4 key={i} className="update-notes-h3">
          {trimmed.slice(4)}
        </h4>,
      );
    } else if (trimmed.startsWith("## ")) {
      flushList(i);
      elements.push(
        <h3 key={i} className="update-notes-h2">
          {trimmed.slice(3)}
        </h3>,
      );
    } else if (trimmed.startsWith("# ")) {
      flushList(i);
      elements.push(
        <h2 key={i} className="update-notes-h1">
          {trimmed.slice(2)}
        </h2>,
      );
    } else if (/^[-*]\s+/.test(trimmed)) {
      listItems.push(trimmed.replace(/^[-*]\s+/, ""));
    } else {
      flushList(i);
      elements.push(
        <p key={i} className="update-notes-p">
          {renderFormattedText(trimmed)}
        </p>,
      );
    }
  });
  flushList(lines.length);
  return <div className="update-notes-content">{elements}</div>;
}

export function UpdateDialog({
  automatic = false,
  onClose,
}: {
  automatic?: boolean;
  onClose: () => void;
}) {
  const [result, setResult] = useState<UpdateInfo | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    loaded: number;
    total: number;
    percent: number;
  } | null>(null);
  const [downloadedBlob, setDownloadedBlob] = useState<{
    blob: Blob;
    filename: string;
  } | null>(null);
  const [actionError, setActionError] = useState("");
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    setResult(null);
    setError("");
    setActionError("");
    setDownloading(false);
    setDownloadProgress(null);
    setDownloadedBlob(null);

    const check = async (): Promise<UpdateInfo> => {
      if (api.checkForUpdates) {
        return api.checkForUpdates();
      }
      return checkSharedUpdates();
    };

    const request = automatic ? (automaticCheck ??= check()) : check();
    void request
      .then((value) => {
        if (alive) {
          setResult(value);
          if (automatic && !value.available) onClose();
        }
      })
      .catch((e) => {
        if (alive) {
          setError(e.message || "Lỗi kiểm tra cập nhật");
          if (automatic) onClose();
        }
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  const platform: UpdatePlatform = result?.platform || resolveUpdatePlatform();
  const platformLabel =
    platform === "windows-x64"
      ? "Windows x64"
      : platform === "android"
        ? "Android (APK)"
        : "Web";

  const handleStartDownload = async (asset: ReleaseAsset) => {
    setActionError("");
    setDownloading(true);
    setDownloadProgress({ loaded: 0, total: asset.size || 0, percent: 0 });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch(asset.downloadUrl, {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const contentLength = response.headers.get("content-length");
      const total = contentLength
        ? parseInt(contentLength, 10)
        : asset.size || 0;
      const reader = response.body?.getReader();

      if (!reader) {
        throw new Error("Không thể khởi tạo luồng đọc dữ liệu.");
      }

      let loaded = 0;
      const chunks: BlobPart[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.length;
          const percent =
            total > 0
              ? Math.min(100, Math.round((loaded / total) * 100))
              : 0;
          setDownloadProgress({ loaded, total: total || loaded, percent });
        }
      }

      const blob = new Blob(chunks, {
        type: asset.contentType || "application/octet-stream",
      });
      setDownloadedBlob({ blob, filename: asset.name });
      setDownloading(false);

      // Trigger automatic save to user's downloads
      triggerBlobSave(blob, asset.name);
    } catch (err: unknown) {
      const e = err as Error;
      if (e?.name === "AbortError") {
        setDownloading(false);
        setDownloadProgress(null);
        return;
      }
      console.warn(
        "[UpdateDialog] Tải qua luồng in-app gặp lỗi, chuyển tiếp sang trình duyệt:",
        e,
      );
      // Seamless fallback to browser download if CORS or network stream fails
      setDownloading(false);
      setDownloadProgress(null);
      void api.openExternal(asset.downloadUrl).catch((openErr) => {
        setActionError(openErr.message || "Không thể mở liên kết tải xuống.");
      });
    }
  };

  const triggerBlobSave = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const cancelDownload = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setDownloading(false);
    setDownloadProgress(null);
  };

  return (
    <DeskDialog
      open={!automatic || !!result?.available}
      title="Cập nhật ứng dụng"
      subtitle={`ZerotoHero · ${platformLabel}`}
      onClose={onClose}
    >
      <div className="update-dialog-body">
        {/* Loading / Checking state */}
        {!result && !error && (
          <div className="profile-update-status" aria-live="polite">
            <Icon name="refresh" className="animate-spin" />
            <p>Đang kiểm tra phiên bản mới từ GitHub...</p>
          </div>
        )}

        {/* Error state */}
        {error && (
          <div className="update-alert-box" role="alert">
            <p>
              <strong>Lỗi kiểm tra cập nhật:</strong> {error}
            </p>
          </div>
        )}

        {/* Action Error */}
        {actionError && (
          <div className="profile-error" role="alert">
            {actionError}
          </div>
        )}

        {/* Up to date */}
        {result &&
          !result.available &&
          !error &&
          result.status !== "platform-unsupported" && (
            <div className="profile-update-status" aria-live="polite">
              <span style={{ color: "#227c3e", display: "inline-flex" }}>
                <Icon name="check" />
              </span>
              <p>{result.message}</p>
              <small>
                Phiên bản hiện tại: {result.currentVersion}
                {result.latestVersion && ` · Mới nhất: ${result.latestVersion}`}
              </small>
            </div>
          )}

        {/* Platform unsupported */}
        {result && result.status === "platform-unsupported" && (
          <div className="update-alert-box" role="alert">
            <p>{result.message}</p>
            <small
              style={{ display: "block", marginTop: 6, color: "var(--soft)" }}
            >
              Bản phát hành {result.latestVersion} hiện chưa bao gồm gói cài đặt
              cho {platformLabel}.
            </small>
          </div>
        )}

        {/* Update available */}
        {result && result.available && (
          <>
            <div className="update-version-card">
              <div className="update-version-title">
                <span>Phiên bản {result.latestVersion}</span>
                <span
                  className={`update-badge ${platform === "windows-x64" ? "windows" : platform === "android" ? "android" : "web"}`}
                >
                  {platformLabel}
                </span>
              </div>
              <div className="update-version-meta">
                <span>Hiện tại: {result.currentVersion}</span>
                {result.releaseName &&
                  result.releaseName !== result.latestVersion && (
                    <span>· {result.releaseName}</span>
                  )}
                {result.publishedAt && (
                  <span>
                    ·{" "}
                    {new Date(result.publishedAt).toLocaleDateString("vi-VN")}
                  </span>
                )}
              </div>
            </div>

            {result.releaseNotes && (
              <div className="update-changelog-section">
                <label>Ghi chú phát hành & Thay đổi mới</label>
                <div className="update-changelog-box">
                  <ReleaseNotesView markdown={result.releaseNotes} />
                </div>
              </div>
            )}

            {result.asset && (
              <div className="update-asset-card">
                <div>
                  <span className="update-asset-name">{result.asset.name}</span>
                </div>
                <span className="update-asset-size">
                  {formatFileSize(result.asset.size)}
                </span>
              </div>
            )}

            {downloading && downloadProgress && (
              <div className="update-progress-container">
                <div className="update-progress-bar">
                  <div
                    className="update-progress-fill"
                    style={{ width: `${downloadProgress.percent}%` }}
                  />
                </div>
                <div className="update-progress-meta">
                  <span>Đang tải gói cập nhật: {downloadProgress.percent}%</span>
                  <span>
                    {formatFileSize(downloadProgress.loaded)} /{" "}
                    {formatFileSize(downloadProgress.total)}
                  </span>
                </div>
              </div>
            )}

            {downloadedBlob && (
              <div className="update-success-box">
                <strong>Đã tải xong: {downloadedBlob.filename}</strong>
                {platform === "windows-x64" ? (
                  <p style={{ margin: 0 }}>
                    Tệp cập nhật đã được lưu vào thư mục Downloads của bạn. Hãy
                    giải nén tệp zip và khởi chạy ZerotoHero.exe để áp dụng bản
                    mới.
                  </p>
                ) : (
                  <p style={{ margin: 0 }}>
                    Tệp APK đã được tải về. Hãy mở tệp từ thông báo hoặc thư mục
                    Tải về để tiến hành cài đặt.
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {/* Dialog Actions */}
        <div className="profile-dialog-actions">
          {error && (
            <button
              className="secondary-button"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Thử lại
            </button>
          )}

          {result && !result.available && !error && (
            <button
              className="secondary-button"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Kiểm tra lại
            </button>
          )}

          {downloading && (
            <button className="secondary-button" onClick={cancelDownload}>
              Hủy tải
            </button>
          )}

          {downloadedBlob && (
            <button
              className="secondary-button"
              onClick={() =>
                triggerBlobSave(
                  downloadedBlob.blob,
                  downloadedBlob.filename,
                )
              }
            >
              Lưu lại tệp
            </button>
          )}

          {result?.available &&
            result.asset &&
            !downloading &&
            !downloadedBlob && (
              <>
                {platform === "windows-x64" && (
                  <>
                    <button
                      className="primary-button"
                      onClick={() => handleStartDownload(result.asset!)}
                    >
                      Tải bản cập nhật ({formatFileSize(result.asset.size)})
                    </button>
                    <button
                      className="secondary-button"
                      onClick={() => {
                        void api
                          .openExternal(result.asset!.downloadUrl)
                          .catch((e) => setActionError(e.message));
                      }}
                    >
                      Tải qua trình duyệt
                    </button>
                  </>
                )}

                {platform === "android" && (
                  <button
                    className="primary-button"
                    onClick={() => {
                      void api
                        .openExternal(result.asset!.downloadUrl)
                        .catch((e) => setActionError(e.message));
                    }}
                  >
                    Tải file cài đặt APK (
                    {formatFileSize(result.asset.size)})
                  </button>
                )}
              </>
            )}

          {result?.releaseUrl && (
            <button
              className="secondary-button"
              onClick={() => {
                void api
                  .openExternal(result.releaseUrl!)
                  .catch((e) => setActionError(e.message));
              }}
            >
              Xem trên GitHub
            </button>
          )}

          <button className="secondary-button" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </DeskDialog>
  );
}
