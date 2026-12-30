import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LoginStatus } from "@zerotohero/shared";
import { usePreferences } from "./preferences";
import { EditProfile, UpdateDialog } from "./ProfileDialogs";
import { Icon } from "./components";

export default function ProfileMenu({
  login,
  loggingIn,
  busy,
  onSync,
  onLogin,
  onLogout,
  mobile = false,
}: {
  login: LoginStatus | null | undefined;
  loggingIn: boolean;
  busy?: boolean;
  onSync: () => void;
  onLogin: () => void;
  onLogout: () => Promise<void>;
  mobile?: boolean;
}) {
  const preferences = usePreferences();
  const [dialog, setDialog] = useState<"edit" | "update" | null>(null);
  const [open, setOpen] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const hadDialog = useRef(false);
  useEffect(() => {
    if (!dialog && hadDialog.current) trigger.current?.focus();
    hadDialog.current = !!dialog;
  }, [dialog]);
  const id = useId();
  const user = login?.loggedIn ? login.user : undefined;
  const realName =
    user?.name && user.name !== "Người dùng Quizlet" ? user.name : undefined;
  const name =
    preferences.displayName ||
    realName ||
    user?.username ||
    (login?.loggedIn ? "Tài khoản Quizlet" : "Không gian cá nhân");
  const avatarUrl = preferences.avatarUrl || user?.avatarUrl;
  const disabled = loggingIn || loggingOut || login === undefined;
  useEffect(() => {
    setImageFailed(false);
  }, [avatarUrl]);
  useEffect(() => {
    setOpen(false);
  }, [login?.loggedIn]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    menu.current
      ?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')
      ?.focus();
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div
      ref={root}
      className={`profile-control ${mobile ? "profile-control-mobile account-button" : "sidebar-account"}`}
    >
      <button
        ref={trigger}
        type="button"
        className="profile-trigger"
        aria-label={`Tài khoản: ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="account-monogram" aria-hidden="true">
          {avatarUrl && !imageFailed ? (
            <img
              src={avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
            />
          ) : (
            Array.from(name)[0]?.toUpperCase()
          )}
        </span>
        {!mobile && (
          <span className="profile-label">
            <strong>{name}</strong>
            <small>
              {loggingIn
                ? "Đang kết nối…"
                : login?.loggedIn
                  ? "Đã kết nối Quizlet"
                  : "Học ngoại tuyến sẵn sàng"}
            </small>
          </span>
        )}
        {!mobile && <Icon name="chevron-up" className="profile-chevron" />}
      </button>
      <div
        id={id}
        ref={menu}
        className="profile-popover"
        role="menu"
        hidden={!open}
        inert={!open}
        aria-label="Tùy chọn tài khoản"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
          if (event.key === "Tab") setOpen(false);
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const items = Array.from(
              menu.current?.querySelectorAll<HTMLButtonElement>(
                '[role="menuitem"]:not(:disabled)',
              ) ?? [],
            );
            const current = items.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? items.length - 1
                  : (current +
                      (event.key === "ArrowDown" ? 1 : -1) +
                      items.length) %
                    items.length;
            items[next]?.focus();
          }
        }}
      >
        <div className="profile-menu-heading">
          <strong>{name}</strong>
          <small>
            {user?.username
              ? `@${user.username}`
              : login?.loggedIn
                ? "Tài khoản Quizlet đã kết nối"
                : "Chưa kết nối Quizlet"}
          </small>
        </div>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            setDialog("edit");
          }}
        >
          <Icon name="pencil" />
          Chỉnh sửa hồ sơ
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            setDialog("update");
          }}
        >
          <Icon name="refresh" />
          Kiểm tra cập nhật
        </button>
        {login?.loggedIn ? (
          <>
            <button
              type="button"
              role="menuitem"
              className="profile-logout"
              disabled={loggingOut}
              onClick={async () => {
                close();
                setLoggingOut(true);
                try {
                  await onLogout();
                } finally {
                  setLoggingOut(false);
                }
              }}
            >
              <Icon name="logout" />
              Đăng xuất
            </button>
          </>
        ) : (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              close();
              onLogin();
            }}
          >
            <Icon name="user" />
            Kết nối Quizlet
          </button>
        )}
      </div>
      {dialog === "edit" &&
        createPortal(
          <EditProfile
            login={login}
            onClose={() => {
              setDialog(null);
            }}
          />,
          document.body,
        )}
      {dialog === "update" &&
        createPortal(
          <UpdateDialog
            onClose={() => {
              setDialog(null);
            }}
          />,
          document.body,
        )}
    </div>
  );
}
