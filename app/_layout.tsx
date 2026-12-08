import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { colors } from "@/src/theme";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "@/src/lib/auth";
import * as Notifications from "expo-notifications";
import StyledAlertHost from "@/src/components/StyledAlertHost";
import "@/src/lib/driverBackgroundTask";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const qc = new QueryClient();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="light" />
      <SafeAreaProvider>
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <>
              <Stack screenOptions={{ headerShown: true, headerTintColor: colors.brandPrimary, headerTitleStyle: { color: colors.onSurface, fontWeight: "800" }, headerStyle: { backgroundColor: colors.surface }, headerBackTitle: "Back", headerShadowVisible: false }}>
                <Stack.Screen name="(rider)" options={{ headerShown: false }} />
                <Stack.Screen name="(driver)" options={{ headerShown: false }} />
                <Stack.Screen name="(auth)" options={{ headerShown: false }} />\n                <Stack.Screen name="add-card" options={{ title: "Add card" }} />
              </Stack>
              <StyledAlertHost />
            </>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
