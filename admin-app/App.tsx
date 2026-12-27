import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from "react-native-webview";
import type { ShouldStartLoadRequest } from "react-native-webview/lib/WebViewTypes";
import * as LocalAuthentication from "expo-local-authentication";
import * as Sharing from "expo-sharing";
import { File, Paths } from "expo-file-system";
import { ADMIN_HOME, DOWNLOAD_BRIDGE, isAllowedUrl, safeFileName, type BridgeMessage } from "./lib/admin-shell";

/**
 * FastQue Admin — a private Android shell around the live admin portal (fastque.com).
 * Every admin screen, permission and TOTP check stays on the server; this app adds a device
 * lock, keeps navigation on fastque.com, and saves the portal's exported files.
 */

/** Ask for the fingerprint / screen lock again after the app was in the background this long. */
const RELOCK_AFTER_MS = 60_000;

function LockScreen({ onUnlock, message }: { onUnlock: () => void; message: string | null }) {
  return (
    <View style={styles.center}>
      <Text style={styles.brand}>FastQue Admin</Text>
      <Text style={styles.muted}>{message ?? "Unlock to open the admin portal."}</Text>
      <Pressable style={styles.button} onPress={onUnlock} accessibilityRole="button">
        <Text style={styles.buttonText}>Unlock</Text>
      </Pressable>
    </View>
  );
}

export default function App() {
  const webRef = useRef<WebView>(null);
  const canGoBack = useRef(false);
  const backgroundAt = useRef<number | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const unlock = useCallback(async () => {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const level = await LocalAuthentication.getEnrolledLevelAsync();
      if (!hasHardware || level === LocalAuthentication.SecurityLevel.NONE) {
        // No fingerprint and no screen lock on this phone: nothing to check against. The admin
        // login (password + TOTP) still protects the portal itself.
        setLockMessage(null);
        setUnlocked(true);
        return;
      }
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "Unlock FastQue Admin",
        cancelLabel: "Cancel",
        disableDeviceFallback: false,
      });
      if (result.success) {
        setLockMessage(null);
        setUnlocked(true);
      } else {
        setLockMessage("Not unlocked. Tap Unlock to try again.");
      }
    } catch {
      setLockMessage("Could not check the phone lock. Tap Unlock to try again.");
    }
  }, []);

  useEffect(() => {
    void unlock();
  }, [unlock]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") backgroundAt.current = Date.now();
      if (state === "active" && backgroundAt.current !== null) {
        const away = Date.now() - backgroundAt.current;
        backgroundAt.current = null;
        if (away >= RELOCK_AFTER_MS) {
          setUnlocked(false);
          void unlock();
        }
      }
    });
    return () => sub.remove();
  }, [unlock]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (unlocked && canGoBack.current) {
        webRef.current?.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [unlocked]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const onShouldStart = useCallback((req: ShouldStartLoadRequest) => {
    if (isAllowedUrl(req.url)) return true;
    // tel:, mailto:, WhatsApp, Maps and any other site open outside the admin app.
    void Linking.openURL(req.url).catch(() => setNotice("This link can't be opened on this phone."));
    return false;
  }, []);

  const onMessage = useCallback(async (event: WebViewMessageEvent) => {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(event.nativeEvent.data) as BridgeMessage;
    } catch {
      return;
    }
    if (msg.type === "open") {
      if (isAllowedUrl(msg.url)) webRef.current?.injectJavaScript(`window.location.href = ${JSON.stringify(msg.url)}; true;`);
      else void Linking.openURL(msg.url).catch(() => setNotice("This link can't be opened on this phone."));
      return;
    }
    if (msg.type === "download-error") {
      setNotice("The file could not be saved. Please try again.");
      return;
    }
    try {
      const file = new File(Paths.cache, safeFileName(msg.name));
      if (file.exists) file.delete();
      file.create();
      file.write(msg.base64, { encoding: "base64" });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: msg.mime, dialogTitle: msg.name });
      } else {
        setNotice("File saved, but sharing isn't available on this phone.");
      }
    } catch {
      setNotice("The file could not be saved. Please try again.");
    }
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <StatusBar style="light" />
        {!unlocked ? (
          <LockScreen onUnlock={() => void unlock()} message={lockMessage} />
        ) : failed ? (
          <View style={styles.center}>
            <Text style={styles.brand}>No connection</Text>
            <Text style={styles.muted}>Check the internet and try again.</Text>
            <Pressable
              style={styles.button}
              accessibilityRole="button"
              onPress={() => {
                setFailed(false);
                webRef.current?.reload();
              }}
            >
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
        {unlocked && (
          <WebView
            ref={webRef}
            style={[styles.web, failed && styles.hidden]}
            source={{ uri: ADMIN_HOME }}
            applicationNameForUserAgent="FastQueAdminApp/1.0"
            sharedCookiesEnabled
            thirdPartyCookiesEnabled={false}
            domStorageEnabled
            javaScriptEnabled
            setSupportMultipleWindows={false}
            mixedContentMode="never"
            originWhitelist={["https://*", "about:*", "blob:*", "data:*"]}
            injectedJavaScriptBeforeContentLoaded={DOWNLOAD_BRIDGE}
            injectedJavaScript={DOWNLOAD_BRIDGE}
            onShouldStartLoadWithRequest={onShouldStart}
            onNavigationStateChange={(nav: WebViewNavigation) => {
              canGoBack.current = nav.canGoBack;
            }}
            onMessage={(e) => void onMessage(e)}
            onError={() => setFailed(true)}
            startInLoadingState
            renderLoading={() => (
              <View style={[styles.center, StyleSheet.absoluteFill]}>
                <ActivityIndicator color="#F0396B" size="large" />
              </View>
            )}
          />
        )}
        {notice && (
          <View style={styles.toast} pointerEvents="none">
            <Text style={styles.toastText}>{notice}</Text>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0E0C0B" },
  web: { flex: 1, backgroundColor: "#0E0C0B" },
  hidden: { display: "none" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#0E0C0B" },
  brand: { color: "#FFFFFF", fontSize: 26, fontWeight: "700", marginBottom: 8 },
  muted: { color: "#B9B2AA", fontSize: 15, textAlign: "center", marginBottom: 24 },
  button: { backgroundColor: "#F0396B", paddingHorizontal: 28, paddingVertical: 12, borderRadius: 999 },
  buttonText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  toast: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 32,
    backgroundColor: "#2A2622",
    borderRadius: 12,
    padding: 14,
  },
  toastText: { color: "#FFFFFF", fontSize: 14, textAlign: "center" },
});
