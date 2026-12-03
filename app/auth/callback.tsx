import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase } from "@/src/lib/supabase";
import { colors, spacing } from "@/src/theme";

export default function AuthCallback() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; error?: string; error_description?: string; next?: string }>();
  const handled = useRef(false);
  const [message, setMessage] = useState("Securing your Lotty Go account…");

  useEffect(() => {
    if (handled.current) return;
    const code = typeof params.code === "string" ? params.code : null;
    const error = typeof params.error_description === "string"
      ? params.error_description
      : typeof params.error === "string" ? params.error : null;
    const isPasswordReset = params.next === "reset-password";

    if (error) {
      handled.current = true;
      setMessage(isPasswordReset
        ? "This password reset link is invalid or has expired. Please request a new reset email."
        : "Email verification could not be completed. Please open the verification link again or request a new one.");
      return;
    }
    if (!code) {
      setMessage("Waiting for your secure account link…");
      return;
    }

    handled.current = true;
    let active = true;
    (async () => {
      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
      if (!active) return;
      if (exchangeError) {
        setMessage(isPasswordReset
          ? "This password reset link has expired or has already been used. Please request a new reset email."
          : "This verification link may have expired. Please request a new verification email and try again.");
        return;
      }
      if (isPasswordReset) router.replace("/reset-password");
      else router.replace("/");
    })().catch(() => {
      if (active) setMessage(isPasswordReset
        ? "Could not open the password reset session. Please request a new reset email and try again."
        : "Could not finish verification. Please request a new verification email and try again.");
    });
    return () => { active = false; };
  }, [params.code, params.error, params.error_description, params.next, router]);

  return (
    <View style={styles.root}>
      <ActivityIndicator size="large" color={colors.brandPrimary} />
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.lg, backgroundColor: colors.surface },
  message: { color: colors.onSurface, fontSize: 16, lineHeight: 24, textAlign: "center" },
});
