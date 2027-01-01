// Two boxes for a new password (and the one used now), for Account and for the first login.
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonRow, IconButton } from "@/components/Button";
import { TextField } from "@/components/Form";
import { Banner } from "@/components/Label";

import { ApiError, isOffline } from "@/lib/api";
import { useAuth } from "./authStore";
import { useColors } from "@/lib/settings";

const LTR = { direction: "ltr", textAlign: "left", writingDirection: "ltr" } as const;
export const SHORTEST = 8;

export function PasswordForm({ askCurrent, submit, onDone }: { askCurrent: boolean; submit: string; onDone: () => void }) {
  const colors = useColors();
  const { t } = useTranslation();
  const { choosePassword } = useAuth();
  const [current, setCurrent] = useState("");
  const [first, setFirst] = useState("");
  const [again, setAgain] = useState("");
  const [visible, setVisible] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [failed, setFailed] = useState<"offline" | "failed" | null>(null);
  const short = first.length < SHORTEST;
  const different = first !== again;

  const save = async () => {
    setTried(true);
    if (busy || short || different || (askCurrent && !current)) return;
    setBusy(true);
    setWrong(false);
    setFailed(null);
    try {
      await choosePassword(askCurrent ? current : null, first);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.message === "wrong_password") setWrong(true);
      else setFailed(isOffline(e) ? "offline" : "failed");
      setBusy(false);
    }
  };
  const box = { secureTextEntry: !visible, autoCapitalize: "none", autoCorrect: false, maxLength: 72, style: LTR } as const;
  return (
    <>
      {askCurrent ? (
        <TextField
          {...box}
          label={t("password.current")}
          value={current}
          onChangeText={(v) => {
            setCurrent(v);
            setWrong(false);
          }}
          autoComplete="current-password"
          textContentType="password"
          error={wrong ? t("password.wrong") : tried && !current ? t("login.missing.password") : null}
        />
      ) : null}
      <TextField
        {...box}
        label={t("password.new")}
        value={first}
        onChangeText={setFirst}
        autoComplete="new-password"
        textContentType="newPassword"
        hint={t("password.hint", { count: SHORTEST })}
        error={tried && short ? t("password.short", { count: SHORTEST }) : null}
        end={<IconButton icon={visible ? "eyeOff" : "eye"} label={visible ? t("login.hidePassword") : t("login.showPassword")} color={colors.textSecondary} onPress={() => setVisible((v) => !v)} />}
      />
      <TextField {...box} label={t("password.again")} value={again} onChangeText={setAgain} autoComplete="new-password" textContentType="newPassword" onSubmitEditing={() => void save()} returnKeyType="go" error={tried && !short && different ? t("password.different") : null} />
      {failed ? <Banner tone="danger" icon={failed === "offline" ? "offline" : undefined} title={t(failed === "offline" ? "login.error.offline" : "admin.person.failed")} /> : null}
      <ButtonRow>
        <Button label={busy ? t("top.loading") : submit} onPress={() => void save()} disabled={busy} />
      </ButtonRow>
    </>
  );
}
