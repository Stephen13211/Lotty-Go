import Icon from "@react-native-vector-icons/material-design-icons";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "@/src/lib/supabase";
import { useAuth } from "@/src/lib/auth";
import { getDriverProfile } from "@/src/lib/driver";
import { colors, radius, spacing } from "@/src/theme";

type Bank = { name: string; code: string; supported_types?: string[] };
export default function BankPayoutSetup() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const [banks, setBanks] = useState<Bank[]>([]);
  const [selected, setSelected] = useState<Bank | null>(null);
  const [search, setSearch] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState<"personal" | "business">("personal");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string>("not_connected");
  const [recipientId, setRecipientId] = useState<string | null>(null);
  const [bankSummary, setBankSummary] = useState("");
  const [approved, setApproved] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [bankResult, profile] = await Promise.all([
          supabase.functions.invoke("paystack-driver-payout", { body: { action: "list_banks" } }),
          session ? getDriverProfile(session.user.id) : Promise.resolve(null),
        ]);
        if (bankResult.error) throw bankResult.error;
        if (alive) {
          setBanks(bankResult.data?.banks ?? []);
          setApproved(profile?.application_status === "approved");
          setStatus(profile?.payout_status ?? "not_connected");
          setRecipientId(profile?.payout_transfer_recipient_code ?? null);
          setAccountName(profile?.payout_account_name ?? profile?.legal_name ?? "");
          if(profile?.payout_transfer_recipient_code) setBankSummary([profile.payout_bank_name, profile.payout_account_name, profile.payout_account_last4 ? `ending ${profile.payout_account_last4}` : ""].filter(Boolean).join(" · "));
          if(profile?.payout_transfer_recipient_code && profile?.payout_recipient_id){
            supabase.functions.invoke("paystack-driver-payout",{body:{action:"refresh_status"}})
              .then(({data,error})=>{ if(error) console.warn("Could not refresh payout verification:",error.message); else if(data?.payout_status) { setStatus(data.payout_status); setBankSummary([data.bank_name, data.account_name, data.account_last4 ? `ending ${data.account_last4}` : ""].filter(Boolean).join(" · ")); } });
          }
        }
      } catch (e: any) {
        if (alive) Alert.alert("Could not load banks", e?.message ?? "Please try again.");
      } finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [session?.user.id]);

  const filtered = useMemo(() => banks.filter(b => b.name.toLowerCase().includes(search.toLowerCase())), [banks, search]);
  const submit = async () => {
    if (!selected || !/^\d{4,20}$/.test(accountNumber.replace(/\s/g, "")) || accountName.trim().length < 3) {
      Alert.alert("Check bank details", "Choose your bank and enter a valid account number.");
      return;
    }
    Alert.alert(
      "Before you continue",
      recipientId
        ? "This replaces the driver bank payout account and Paystack transfer recipient."
        : "This sends the driver's bank details to Paystack to create a payout subaccount and transfer recipient. Continue only with the driver's consent.",
      [{ text: "Not now", style: "cancel" }, { text: "Continue", onPress: async () => {
        setSaving(true);
        try {
          const { data, error } = await supabase.functions.invoke("paystack-driver-payout", {
            body: { action: recipientId ? "replace_recipient" : "create_recipient", bank_code: selected.code, account_number: accountNumber.replace(/\s/g, ""), account_name: accountName.trim(), account_type: accountType },
          });
          if (error) throw error;
          setStatus(data?.payout_status ?? "pending");
          if (data?.payout_transfer_recipient_code) setRecipientId(data.payout_transfer_recipient_code);
          if (data?.payout_transfer_recipient_code) setBankSummary([data.bank_name, data.account_name, data.account_last4 ? `ending ${data.account_last4}` : ""].filter(Boolean).join(" · "));
          Alert.alert("Request submitted", data?.message ?? "Paystack returned a payout setup response.");
        } catch (e: any) {
          Alert.alert("Payout setup failed", e?.message ?? "Please try again.");
        } finally { setSaving(false); }
      }}],
    );
  };

  return <ScrollView style={{ flex: 1, backgroundColor: colors.surface }} contentContainerStyle={{ padding: spacing.xl, paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.md }}>
    <Text style={s.title}>Bank payout setup</Text>
    <Text style={s.muted}>Link the bank account where your driver earnings should be settled. You can request a replacement later; card rides pause until the replacement is verified.</Text>
    <View style={s.status}>
      <Icon name="shield-check-outline" size={22} color={colors.brandPrimary}/>
      <View style={{ flex: 1 }}>
        <Text style={s.statusTitle}>Payout status: {status.replace("_", " ")}</Text>
        <Text style={s.muted}>Card earnings: 82% driver · 18% Lotty Go. Cash rides remain 100% yours.</Text>
        {bankSummary ? <Text style={s.muted}>{bankSummary}</Text> : null}
      </View>
    </View>
    {!approved ? <View style={s.warning}><Text style={s.warningText}>Your driver application must be approved before you can link a payout account.</Text></View> : null}
    <Text style={s.label}>BANK</Text>
    <TextInput value={search} onChangeText={setSearch} placeholder="Search South African banks" placeholderTextColor={colors.muted} style={s.input}/>
    {loading ? <ActivityIndicator color={colors.brandPrimary}/> : <View style={s.bankList}>
      {filtered.slice(0, 30).map(bank => <Pressable key={bank.code} onPress={() => setSelected(bank)} style={[s.bank, selected?.code === bank.code && s.bankSelected]}>
        <Text style={s.bankText}>{bank.name}</Text>
        {selected?.code === bank.code ? <Icon name="check-circle" color={colors.brandPrimary} size={20}/> : null}
      </Pressable>)}
      {!filtered.length ? <Text style={s.muted}>No matching bank found.</Text> : null}
    </View>}
    {selected ? <Text style={s.selected}>Selected: {selected.name}</Text> : null}
    <Text style={s.label}>ACCOUNT HOLDER NAME</Text>
    <TextInput value={accountName} onChangeText={setAccountName} placeholder="Name registered with the bank" placeholderTextColor={colors.muted} style={s.input} autoCapitalize="words"/>
    <Text style={s.label}>ACCOUNT TYPE</Text>
    <View style={{ flexDirection: "row", gap: spacing.sm }}>
      {(["personal", "business"] as const).map(type => <Pressable key={type} onPress={() => setAccountType(type)} style={[s.type, accountType === type && s.typeActive]}><Text style={{ color: colors.onSurface, fontWeight: "800" }}>{type === "personal" ? "Personal" : "Business"}</Text></Pressable>)}
    </View>
    <Text style={s.label}>ACCOUNT NUMBER</Text>
    <TextInput value={accountNumber} onChangeText={setAccountNumber} keyboardType="number-pad" placeholder="Enter account number" placeholderTextColor={colors.muted} style={s.input} secureTextEntry/>
    <Text style={s.muted}>Your full account number is sent securely to Paystack and is not stored in Lotty Go. Only the last four digits and Paystack recipient references are saved.</Text>
    <Pressable disabled={!approved || saving || loading || !selected || !accountNumber || (status === "pending" && !!recipientId)} onPress={submit} style={[s.button, (!approved || saving || loading || !selected || !accountNumber || (status === "pending" && !!recipientId)) && { opacity: 0.45 }]}>
      {saving ? <ActivityIndicator color="#fff"/> : <Text style={s.buttonText}>{recipientId ? "Change bank account" : "Connect bank account"}</Text>}
    </Pressable>
    {status === "pending" && recipientId ? <Text style={s.disclaimer}>Your bank account is awaiting Paystack verification. Card payouts remain disabled until Paystack confirms the account. Open this screen again to refresh its status.</Text> : null}
    <Text style={s.disclaimer}>Paystack receives these bank details to create a subaccount and transfer recipient. Lotty Go stores the Paystack references, account holder name, bank name and last four digits only. Payouts remain disabled until Paystack marks the subaccount verified.</Text>
  </ScrollView>;
}
const s = StyleSheet.create({
  title:{fontSize:28,fontWeight:"900",color:colors.onSurface}, muted:{fontSize:12,color:colors.muted,lineHeight:18}, label:{fontSize:11,fontWeight:"900",letterSpacing:1,color:colors.muted,marginTop:spacing.sm},
  status:{flexDirection:"row",alignItems:"center",gap:spacing.md,padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.brandTertiary},
  statusTitle:{fontSize:14,fontWeight:"900",color:colors.onBrandTertiary,textTransform:"capitalize"},
  warning:{padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.surfaceSecondary,borderWidth:1,borderColor:colors.border},warningText:{fontSize:13,color:colors.onSurface,fontWeight:"700"},
  input:{minHeight:48,borderWidth:1,borderColor:colors.border,borderRadius:radius.md,paddingHorizontal:spacing.md,color:colors.onSurface},
  bankList:{maxHeight:260,borderWidth:1,borderColor:colors.border,borderRadius:radius.md,overflow:"hidden"},
  bank:{minHeight:44,paddingHorizontal:spacing.md,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},
  bankSelected:{backgroundColor:colors.brandTertiary},bankText:{fontSize:13,color:colors.onSurface,fontWeight:"600"},selected:{fontSize:12,color:colors.brandPrimary,fontWeight:"800"},
  type:{flex:1,minHeight:44,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:colors.border,borderRadius:radius.md},typeActive:{borderColor:colors.brandPrimary,backgroundColor:colors.brandTertiary},
  button:{minHeight:52,borderRadius:radius.pill,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center",marginTop:spacing.sm},buttonText:{color:"#fff",fontWeight:"900",fontSize:15},
  disclaimer:{fontSize:11,color:colors.muted,lineHeight:17}
});
