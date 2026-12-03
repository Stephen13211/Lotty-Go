import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radius, spacing } from "@/src/theme";

type AlertArgs = Parameters<typeof Alert.alert>;
type AlertButtons = NonNullable<AlertArgs[2]>;
type DialogState = { title: string; message?: string; buttons: AlertButtons; onDismiss?: () => void };

export default function StyledAlertHost() {
  const [dialog, setDialog] = useState<DialogState | null>(null);

  useEffect(() => {
    const originalAlert = Alert.alert;
    Alert.alert = ((title, message, buttons, options) => {
      const safeButtons = buttons?.length ? buttons : [{ text: "OK" }];
      setDialog({
        title: title ?? "Lotty Go",
        message: message ?? undefined,
        buttons: safeButtons,
        onDismiss: options?.onDismiss,
      });
    }) as typeof Alert.alert;

    return () => {
      Alert.alert = originalAlert;
    };
  }, []);

  const close = () => {
    const onDismiss = dialog?.onDismiss;
    setDialog(null);
    onDismiss?.();
  };

  return (
    <Modal
      visible={!!dialog}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.backdrop}>
        <View accessibilityRole="alert" style={styles.dialog}>
          <View style={styles.goldLine} />
          <Text style={styles.title}>{dialog?.title}</Text>
          {!!dialog?.message && <Text style={styles.message}>{dialog.message}</Text>}
          <View style={[styles.actions, (dialog?.buttons.length ?? 0) > 2 && styles.actionsStacked]}>
            {dialog?.buttons.map((button, index) => {
              const destructive = button.style === "destructive";
              const cancel = button.style === "cancel";
              return (
                <Pressable
                  key={index}
                  accessibilityRole="button"
                  onPress={() => {
                    setDialog(null);
                    button.onPress?.();
                  }}
                  style={({ pressed }) => [
                    styles.button,
                    (dialog.buttons.length ?? 0) === 1 && styles.singleButton,
                    cancel && styles.cancelButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.buttonText, destructive && styles.destructiveText, cancel && styles.cancelText]}>
                    {button.text ?? "OK"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  dialog: {
    width: "100%",
    maxWidth: 360,
    borderRadius: radius.lg,
    backgroundColor: "#111113",
    borderWidth: 1,
    borderColor: "#51431F",
    padding: spacing.lg,
    overflow: "hidden",
    elevation: 18,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
  },
  goldLine: {
    height: 3,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.pill,
    marginBottom: spacing.md,
  },
  title: {
    color: colors.onSurface,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "900",
  },
  message: {
    color: "#D4D1C8",
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.sm,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  actionsStacked: {
    flexDirection: "column",
    alignItems: "stretch",
  },
  button: {
    minHeight: 42,
    minWidth: 84,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandPrimary,
  },
  singleButton: {
    minWidth: 104,
    alignSelf: "flex-end",
  },
  cancelButton: {
    backgroundColor: "#242328",
    borderWidth: 1,
    borderColor: "#49464D",
  },
  buttonText: {
    color: "#111113",
    fontSize: 13,
    fontWeight: "900",
  },
  cancelText: {
    color: "#F1EFE8",
  },
  destructiveText: {
    color: "#6F1519",
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.98 }],
  },
});
