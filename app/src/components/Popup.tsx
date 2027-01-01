// The app's own windows, the same on phones and in the browser:
//   askFirst   a question before something happens. The button says what happens, never "Yes"
//   tell       something the person must have read, with one button
//   Sheet      a choice or a short form, from the bottom of the page
//   showToast  a short message at the bottom that goes away by itself, often with "Undo"
// PopupHost draws them. It is once at the top of the app (see app/_layout.tsx).
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, useWindowDimensions, View, type Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { radius, space, touch } from "@/constants/theme";
import { shown } from "@/lib/names";
import { useSettings, useColors } from "@/lib/settings";
import { AppText } from "./AppText";
import { Button, type ButtonKind } from "./Button";
import { Icon, type IconName } from "./Icon";
import { Lead, type Tone } from "./List";

type Question = {
  title: string;
  body?: string;
  yes: string; // what happens: "Cancel the request"
  no?: string; // default: "Go back"
  icon?: IconName;
  tone?: Tone;
  yesKind?: ButtonKind; // default: primary, or danger for the tone "danger"
  onYes: () => void;
};
type Message = Omit<Question, "yes" | "no" | "onYes"> & { onClose?: () => void };
type Toast = { text: string; action?: string; onAction?: () => void };
type Shown = { question?: Question; message?: Message; toast?: Toast; key: number };

let show: (s: Shown) => void = () => {};
let count = 0;
export const askFirst = (question: Question) => show({ question, key: ++count });
export const tell = (message: Message) => show({ message, key: ++count });
export const showToast = (toast: Toast) => show({ toast, key: ++count });

const TOAST_MS = 6000; // a wrong tap in the sun is easy: long enough to undo it

export function PopupHost() {
  const { t } = useTranslation();
  const [popup, setPopup] = useState<Shown | null>(null);
  const [toast, setToast] = useState<Shown | null>(null);
  useEffect(() => {
    show = (s) => (s.toast ? setToast(s) : setPopup(s));
    return () => {
      show = () => {};
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const q = popup?.question;
  const m = popup?.message;
  const about = q ?? m;
  const close = () => {
    setPopup(null);
    m?.onClose?.();
  };
  return (
    <>
      {toast?.toast ? (
        <ToastBar
          toast={toast.toast}
          onAction={() => {
            setToast(null);
            toast.toast?.onAction?.();
          }}
        />
      ) : null}
      <Window visible={!!about} title={about?.title ?? ""} onClose={close} place="middle">
        {about ? (
          <>
            {about.icon ? <Lead icon={about.icon} tone={about.tone} size={52} /> : null}
            <WindowTitle>{about.title}</WindowTitle>
            {about.body ? <AppText variant="secondary">{about.body}</AppText> : null}
            <View style={{ gap: space.sm, marginTop: space.xs }}>
              {q ? (
                <>
                  <Wide>
                    <Button
                      label={q.yes}
                      kind={q.yesKind ?? (q.tone === "danger" ? "danger" : "primary")}
                      onPress={() => {
                        setPopup(null);
                        q.onYes();
                      }}
                    />
                  </Wide>
                  <Wide>
                    <Button label={q.no ?? t("common.goBack")} kind="quiet" onPress={close} />
                  </Wide>
                </>
              ) : (
                <Wide>
                  <Button label={t("common.ok")} onPress={close} />
                </Wide>
              )}
            </View>
          </>
        ) : null}
      </Window>
    </>
  );
}

const Wide = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row" }}>{children}</View>;

/** A choice or a short form from the bottom of the page. */
export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const colors = useColors();
  return (
    <Window visible={visible} title={title} onClose={onClose} place="bottom">
      <View style={{ alignSelf: "center", width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border }} />
      <WindowTitle>{title}</WindowTitle>
      {children}
    </Window>
  );
}

/** The title is read first by a screen reader. */
function WindowTitle({ children }: { children: string }) {
  const ref = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (Platform.OS === "web") return; // the browser reads the window's name by itself
    const timer = setTimeout(() => {
      if (ref.current) AccessibilityInfo.sendAccessibilityEvent(ref.current, "focus");
    }, 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <AppText ref={ref} variant="section" accessibilityRole="header" style={{ fontSize: 22 }}>
      {children}
    </AppText>
  );
}

function Window({ visible, title, onClose, place, children }: { visible: boolean; title: string; onClose: () => void; place: "middle" | "bottom"; children: ReactNode }) {
  const colors = useColors();
  const { t } = useTranslation();
  const { rtl } = useSettings();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const bottom = place === "bottom";
  return (
    // The phone's back button and Escape close the window and do nothing else.
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ flex: 1, justifyContent: bottom ? "flex-end" : "center", padding: bottom ? 0 : space.xl, direction: rtl ? "rtl" : "ltr" }}>
          <View
            role="dialog"
            aria-label={shown(title)}
            accessibilityViewIsModal
            style={{
              width: "100%",
              maxWidth: 480,
              maxHeight: height - insets.top - space.xl,
              alignSelf: "center",
              borderRadius: 20,
              ...(bottom ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 } : null),
              backgroundColor: colors.card,
              overflow: "hidden",
            }}
          >
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: space.md, padding: space.xl, paddingTop: bottom ? space.md : space.xl, paddingBottom: space.xl + (bottom ? insets.bottom : 0) }}
            >
              {children}
            </ScrollView>
          </View>
          {/* Behind the window, but after it, so that a keyboard starts at the window's own buttons. */}
          <Pressable
            onPress={onClose}
            accessibilityLabel={t("common.close")}
            tabIndex={-1}
            style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, zIndex: -1, backgroundColor: colors.scrim }}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ToastBar({ toast, onAction }: { toast: Toast; onAction: () => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: space.lg, right: space.lg, bottom: 84 + insets.bottom, zIndex: 10 }}>
      <View
        accessibilityLiveRegion="polite"
        style={{
          width: "100%",
          maxWidth: 480,
          alignSelf: "center",
          minHeight: touch.min + 4,
          flexDirection: "row",
          alignItems: "center",
          gap: space.md,
          paddingStart: space.lg,
          paddingEnd: space.sm,
          paddingVertical: space.xs,
          borderRadius: radius.card,
          backgroundColor: colors.toast,
          boxShadow: `0 10px 30px ${colors.shadow}`,
        }}
      >
        <Icon name="done" size={20} color={colors.onToast} />
        <AppText variant="secondary" color={colors.onToast} style={{ flex: 1 }}>
          {toast.text}
        </AppText>
        {toast.action ? (
          <Pressable onPress={onAction} accessibilityRole="button" style={{ minHeight: touch.small, minWidth: 64, alignItems: "center", justifyContent: "center" }}>
            <AppText variant="bodyStrong" color={colors.toastLink}>
              {toast.action}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
