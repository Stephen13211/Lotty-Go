import React, { useEffect, useState } from "react";
import { Alert as NativeAlert, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radius, spacing } from "@/src/theme";

type AlertButton = { text?: string; onPress?: () => void | Promise<void>; style?: "default" | "cancel" | "destructive" };
type AlertOptions = { cancelable?: boolean; onDismiss?: () => void };
type AlertPayload = { title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions };
let present: ((payload: AlertPayload) => void) | null = null;

export const Alert = {
  alert(title?: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    const payload: AlertPayload = { title: title ?? "", message, buttons: buttons?.length ? buttons : [{ text: "OK" }], options };
    if (present) present(payload);
    else NativeAlert.alert(payload.title, payload.message, payload.buttons as any, payload.options);
  },
};

export function AlertProvider({ children }: { children: React.ReactNode }) {
  const [payload, setPayload] = useState<AlertPayload | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    present = next => { setBusy(false); setPayload(next); };
    return () => { present = null; };
  }, []);
  const close = () => { if (busy) return; const onDismiss = payload?.options?.onDismiss; setPayload(null); onDismiss?.(); };
  const choose = async (button: AlertButton) => {
    if (busy) return;
    if (!button.onPress) { close(); return; }
    try { setBusy(true); await button.onPress(); setBusy(false); setPayload(null); }
    catch { setBusy(false); setPayload(null); }
  };
  const buttons = payload?.buttons ?? [];
  return <>
    {children}
    <Modal transparent visible={!!payload} animationType="fade" statusBarTranslucent onRequestClose={close}>
      <View style={s.backdrop}>
        <View style={s.panel}>
          <View style={s.accent} />
          <View style={s.brandRow}><View style={s.brandMark}><Text style={s.brandMarkText}>L</Text></View><Text style={s.brand}>LOTTY GO</Text><View style={{ flex: 1 }} /><View style={s.goldDot} /></View>
          {!!payload?.title && <Text style={s.title}>{payload.title}</Text>}
          {!!payload?.message && <Text style={s.message}>{payload.message}</Text>}
          <View style={[s.actions, buttons.length > 1 && s.actionsMultiple]}>
            {buttons.map((button, index) => {
              const destructive = button.style === "destructive";
              const cancel = button.style === "cancel";
              return <Pressable key={index} disabled={busy} onPress={() => choose(button)} style={[s.button, cancel && s.cancelButton, destructive && s.dangerButton, buttons.length > 1 && s.multiButton]}>
                <Text style={[s.buttonText, cancel && s.cancelText, destructive && s.dangerText]}>{button.text ?? "OK"}</Text>
              </Pressable>;
            })}
          </View>
        </View>
      </View>
    </Modal>
  </>;
}
const s = StyleSheet.create({
  backdrop:{flex:1,backgroundColor:"rgba(0,0,0,0.78)",justifyContent:"center",alignItems:"center",padding:24},
  panel:{width:"100%",maxWidth:420,backgroundColor:"#171719",borderRadius:24,borderWidth:1,borderColor:"#665323",padding:22,overflow:"hidden",shadowColor:"#D4AF37",shadowOpacity:0.22,shadowRadius:24,shadowOffset:{width:0,height:10},elevation:18},
  accent:{height:3,backgroundColor:colors.brandPrimary,position:"absolute",top:0,left:0,right:0},
  brandRow:{flexDirection:"row",alignItems:"center",gap:9,marginBottom:18},
  brandMark:{width:28,height:28,borderRadius:9,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},
  brandMarkText:{fontSize:17,fontWeight:"900",color:"#111"},
  brand:{fontSize:10,letterSpacing:2.2,fontWeight:"900",color:"#D4AF37"},
  goldDot:{width:7,height:7,borderRadius:4,backgroundColor:"#F9E27D"},
  title:{fontSize:20,lineHeight:26,fontWeight:"900",color:"#FFFFFF",marginBottom:9},
  message:{fontSize:14,lineHeight:21,color:"#D1D0CB"},
  actions:{marginTop:22,flexDirection:"row",justifyContent:"flex-end",gap:10},
  actionsMultiple:{flexWrap:"wrap"},
  button:{minHeight:44,minWidth:100,paddingHorizontal:18,borderRadius:14,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},
  multiButton:{flex:1},
  buttonText:{fontSize:13,fontWeight:"900",color:"#111"},
  cancelButton:{backgroundColor:"#29292D",borderWidth:1,borderColor:"#44444A"},
  cancelText:{color:"#E8E6DF"},
  dangerButton:{backgroundColor:"#35191B",borderWidth:1,borderColor:"#8E343A"},
  dangerText:{color:"#FF858A"},
});
