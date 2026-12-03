import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "@/src/lib/supabase";
import { colors, radius, spacing } from "@/src/theme";

export default function ResetPassword() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      setHasRecoverySession(!sessionError && !!data.session);
      setCheckingSession(false);
      if (sessionError || !data.session) {
        setError("This password reset link is invalid, expired, or has already been used. Please request a new reset email.");
      }
    }).catch(() => {
      if (!active) return;
      setHasRecoverySession(false);
      setCheckingSession(false);
      setError("Could not verify your reset link. Please request a new reset email.");
    });
    return () => { active = false; };
  }, []);

  const submit = async () => {
    setError("");
    if (!hasRecoverySession) {
      setError("Please open the latest password reset email link before choosing a new password.");
      return;
    }
    if (password.length < 8) { setError("Use at least 8 characters for your new password."); return; }
    if (password !== confirm) { setError("The passwords do not match."); return; }
    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.updateUser({ password });
      if (authError) throw authError;
      setSuccess(true);
    } catch (e: any) {
      setError(e?.message ?? "Could not update password. Open the latest reset email link and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (checkingSession) {
    return <View style={s.root}><ActivityIndicator size="large" color={colors.brandPrimary} /><Text style={s.sub}>Verifying your secure password reset link…</Text></View>;
  }

  return (
    <View style={s.root}>
      <Text style={s.title}>Choose a new password</Text>
      <Text style={s.sub}>Enter and confirm your new Lotty Go password.</Text>
      {hasRecoverySession && !success && <>
        <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" placeholder="New password" placeholderTextColor={colors.muted} style={s.input} />
        <TextInput value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" placeholder="Confirm new password" placeholderTextColor={colors.muted} style={s.input} />
      </>}
      {!!error && <Text style={s.error}>{error}</Text>}
      {success
        ? <>
            <Text style={s.success}>Your password has been updated successfully. You can now use it to log in to Lotty Go.</Text>
            <Pressable onPress={() => router.replace("/")} style={s.button}><Text style={s.buttonText}>Continue to Lotty Go</Text></Pressable>
          </>
        : hasRecoverySession
          ? <Pressable disabled={busy} onPress={submit} style={[s.button, busy && { opacity: 0.7 }]}>{busy ? <ActivityIndicator color={colors.onBrandPrimary} /> : <Text style={s.buttonText}>Update password</Text>}</Pressable>
          : <Pressable onPress={() => router.replace("/(auth)/login")} style={s.button}><Text style={s.buttonText}>Back to log in</Text></Pressable>}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface, padding: spacing.xl, justifyContent: "center", gap: spacing.md },
  title: { fontSize: 28, fontWeight: "900", color: colors.onSurface },
  sub: { fontSize: 14, color: colors.muted, marginBottom: spacing.md },
  input: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: 14, fontSize: 16, color: colors.onSurface, borderWidth: 1, borderColor: colors.border },
  button: { minHeight: 54, borderRadius: radius.pill, backgroundColor: colors.brandPrimary, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg, marginTop: spacing.md },
  buttonText: { fontSize: 16, fontWeight: "800", color: colors.onBrandPrimary },
  error: { color: colors.error },
  success: { color: colors.success, fontWeight: "700", lineHeight: 22 },
});
