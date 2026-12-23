import { BackLink } from '@/components/back-link';
import { Redirect, router, useLocalSearchParams, type Href } from 'expo-router';
import Head from 'expo-router/head';
import { useCallback, useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { channels } from '@/lib/signup-source';
import { ActionFeedback, Button, Field, Panel, SelectField } from '@/components/ui';
import { PreferenceSwitcher } from '@/components/preference-switcher';
import { GoogleSignIn } from '@/components/google-sign-in';
import { useAuth } from '@/providers/auth-provider';
import { requiresRoleSelection } from '@/lib/route-access';
import { useAppPreferences } from '@/providers/app-preferences';
import { useHomeIntro } from '@/providers/home-intro-provider';
import { beginDirectGoogleSignIn, takeDirectGoogleResponse } from '@/lib/google-direct-sign-in';
import { colors } from '@/theme';
import { legalAgreementUrl, privacyNoticeUrl, storageNoticeUrl } from '@/lib/privacy-notices';
import { currentEducationIntent, educationIntentDestination, rememberEducationIntent } from '@/lib/education-intent';

export default function SignInScreen() {
  const educationParams = useLocalSearchParams<{ mode?: string; entry?: string; education?: string; subject?: string; accountDeletion?: string }>();
  const { width } = useWindowDimensions();
  const [webWidth, setWebWidth] = useState<number | null>(null);
  // The OAuth redirect result is consumed once after browser navigation.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const update = () => setWebWidth(window.innerWidth);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const compact = (Platform.OS === 'web' ? webWidth ?? width : width) < 850;
  const { language, t } = useAppPreferences();
  const { configured, loading, user, profile, error: authError, signIn, signInWithMagicLink, signInWithGoogle, signInWithGoogleIdToken, signUp, sendPasswordReset } = useAuth();
  const { start: startHomeIntro, cancel: cancelHomeIntro } = useHomeIntro();
  const [mode, setMode] = useState<'sign-in' | 'sign-up' | 'forgot'>('sign-in');
  const [source, setSource] = useState('');
  const [question,skip,referral,other] = {
    en:['How did you hear about Master Classio? (optional)','Prefer not to say','Teacher or friend','Other'],
    es:['¿Cómo conociste Master Classio? (opcional)','Prefiero no responder','Docente o amigo','Otro'],
    tr:['Master Classio’yu nasıl duydunuz? (isteğe bağlı)','Yanıtlamak istemiyorum','Öğretmen veya arkadaş','Diğer'],
  }[language];
  useEffect(() => {
    if (educationParams.mode === 'sign-up' && !educationParams.accountDeletion) setMode('sign-up');
  }, [educationParams.mode, educationParams.accountDeletion]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null); const [messageTone, setMessageTone] = useState<'success' | 'error'>('error'); const [messageContext, setMessageContext] = useState<'password' | 'magic' | 'google'>('password');
  const [submitting, setSubmitting] = useState(false);
  const [returnToDeletion, setReturnToDeletion] = useState(false);
  const accountDeletion = educationParams.accountDeletion === '1' || returnToDeletion;
  useEffect(() => { if (educationParams.education) rememberEducationIntent(educationParams.education, educationParams.subject); }, [educationParams.education, educationParams.subject]);
  const afterSignIn = useCallback(() => accountDeletion ? '/account-deletion' : educationIntentDestination() || '/home', [accountDeletion]);
  const educationRedirect = () => {
    if (Platform.OS !== 'web') return undefined;
    if (accountDeletion) return `${window.location.origin}/sign-in?accountDeletion=1`;
    const intent = currentEducationIntent();
    if (!intent) return undefined;
    const query = new URLSearchParams({ education: intent.publicId });
    if (intent.subject) query.set('subject', intent.subject);
    return `${window.location.origin}/sign-in?${query}`;
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || loading) return;
    const response = takeDirectGoogleResponse();
    if (!response) return;
    // A restored session can finish loading after the Google redirect. In that
    // case the user is already signed in, so the callback must not show an
    // error while the authenticated route is opening.
    if (user) {
      if (response.accountDeletion) router.replace('/account-deletion');
      return;
    }
    if (response.error || !response.token || !response.nonce) {
      setMessageTone('error'); setMessageContext('google'); setMessage(response.error || 'Google sign-in failed.');
      return;
    }
    if (response.accountDeletion) setReturnToDeletion(true);
    else startHomeIntro();
    setSubmitting(true);
    void signInWithGoogleIdToken(response.token, response.nonce).then((error) => {
      setSubmitting(false);
      if (error) { cancelHomeIntro(); setMessageTone('error'); setMessageContext('google'); setMessage(error); }
      else router.replace(response.accountDeletion ? '/account-deletion' : afterSignIn() as Href);
    });
  }, [afterSignIn, cancelHomeIntro, loading, signInWithGoogleIdToken, startHomeIntro, user]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const submit = async () => {
    if (mode === 'sign-in' && !accountDeletion) startHomeIntro();
    setSubmitting(true); setMessage(null);
    const error = mode === 'sign-in' ? await signIn(email, password) : await signUp(email, password, educationRedirect(), source, educationParams.entry);
    setSubmitting(false);
    if (error) { cancelHomeIntro(); setMessageTone('error'); setMessageContext('password'); setMessage(error); }
    else if (mode === 'sign-up') { setMessageTone('success'); setMessageContext('password'); setMessage(t('auth.confirmEmail')); }
    else router.replace(afterSignIn() as Href);
  };

  const sendMagicLink = async () => {
    setSubmitting(true); setMessage(null);
    const error = await signInWithMagicLink(email, educationRedirect(), accountDeletion ? false : undefined);
    setSubmitting(false);
    setMessageTone(error ? 'error' : 'success'); setMessageContext('magic'); setMessage(error || t('auth.magicSent'));
  };

  const requestReset = async () => {
    setSubmitting(true); setMessage(null);
    const error = await sendPasswordReset(email);
    setSubmitting(false);
    setMessageTone(error ? 'error' : 'success'); setMessageContext('password');
    setMessage(error || t('auth.resetSent'));
  };

  const openGoogle = async () => {
    setSubmitting(true); setMessage(null);
    const error = Platform.OS === 'web' ? await beginDirectGoogleSignIn(accountDeletion) : await signInWithGoogle(t('auth.callbackInvalid'));
    if (error) { cancelHomeIntro(); setMessageTone('error'); setMessageContext('google'); setMessage(error); }
    setSubmitting(false);
  };

  if (!loading && user && !submitting) return <Redirect href={(accountDeletion ? '/account-deletion' : requiresRoleSelection(profile) ? '/choose-role' : afterSignIn()) as Href} />;

  const publicLink = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    font: '700 16px/1.35 ClassioSans, system-ui, sans-serif', textDecoration: 'none',
    backgroundColor: colors.surface, color: colors.ink, border: '1px solid '+colors.line,
    borderRadius: 13, padding: '11px 16px', minHeight: 46, boxSizing: 'border-box',
  } as const;
  const [description, library, teachers] = {
    en: ['Sign in to your Master Classio account to see your lesson calendar, assignments and saved resources. Teachers and students use the same sign-in page.', 'Browse resources', 'Find a teacher'],
    es: ['Inicia sesión en Master Classio para gestionar clases, tareas y materiales. Explora recursos públicos o busca un docente sin iniciar sesión.', 'Explorar recursos', 'Buscar docente'],
    tr: ['Dersleri, ödevleri ve materyalleri yönetmek için Master Classio’ya giriş yapın. Giriş yapmadan kaynaklara göz atın veya öğretmen bulun.', 'Kaynaklara göz at', 'Öğretmen bul'],
  }[language];
  const pageTitle = mode === 'sign-in' ? {
    en: 'Master Classio Login | Teacher and Student Sign In',
    es: 'Master Classio | Acceso para docentes y estudiantes',
    tr: 'Master Classio | Öğretmen ve Öğrenci Girişi',
  }[language] : 'Master Classio | ' + (mode === 'forgot' ? t('auth.forgotPassword') : t('auth.createAccount'));
  const canonical = 'https://app.masterclassio.com/sign-in';
  return <ScrollView contentContainerStyle={[styles.page, { backgroundColor: 'transparent' }]} keyboardShouldPersistTaps="handled">
    <SafeAreaView style={styles.safe}>
      <Head>
        <title>{pageTitle}</title>
        <meta name="description" content={description} />
        <link rel="canonical" href={canonical} />
        <meta property="og:url" content={canonical} />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content="https://app.masterclassio.com/logo_classio_light.png" />
      </Head>
      <View style={styles.topbar}><Pressable accessibilityRole="link" accessibilityLabel="Master Classio" onPress={() => router.push('/')}><Image source={require('../../assets/images/classio-logo.png')} resizeMode="contain" style={styles.logo} /></Pressable><View style={styles.topbarActions}><PreferenceSwitcher /><BackLink label={t('auth.explore')} onPress={() => router.push('/')} /></View></View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.layout, compact && styles.layoutCompact]}>
        {!compact ? <View style={styles.story}>
          <Text style={styles.storyEyebrow}>{t('auth.eyebrow')}</Text><Text style={styles.storyTitle}>{t('auth.storyTitle')}</Text><Text style={styles.storyBody}>{t('auth.storyBody')}</Text>
          <View style={styles.promiseList}>{[['01', t('auth.nextTitle'), t('auth.nextBody')], ['02', t('auth.contextTitle'), t('auth.contextBody')], ['03', t('auth.adminTitle'), t('auth.adminBody')]].map(([number, title, body]) => <View key={number} style={styles.promise}><Text style={styles.promiseNumber}>{number}</Text><View style={styles.promiseCopy}><Text style={styles.promiseTitle}>{title}</Text><Text style={styles.promiseBody}>{body}</Text></View></View>)}</View>
        </View> : null}
        <Panel style={[styles.card, compact && styles.cardCompact]}>
          <View style={styles.modeTabs}><Pressable onPress={() => { setMode('sign-in'); setMessage(null); }} style={[styles.modeTab, mode === 'sign-in' && styles.modeActive]}><Text style={[styles.modeText, mode === 'sign-in' && styles.modeTextActive]}>{t('auth.signIn')}</Text></Pressable><Pressable onPress={() => { setMode('sign-up'); setMessage(null); }} style={[styles.modeTab, mode === 'sign-up' && styles.modeActive]}><Text style={[styles.modeText, mode === 'sign-up' && styles.modeTextActive]}>{t('auth.createAccount')}</Text></Pressable></View>
          <Text style={styles.title}>{mode === 'forgot' ? t('auth.forgotPassword') : mode === 'sign-in' ? t('auth.welcome') : t('auth.start')}</Text><Text style={styles.intro}>{mode === 'forgot' ? t('auth.resetIntro') : mode === 'sign-in' ? t('auth.signInIntro') : t('auth.signUpIntro')}</Text>
          {authError === 'account_suspended' ? <Text style={styles.message}>{t('auth.accountSuspended')}</Text> : null}
          {!configured ? <View style={styles.configNotice}><Text style={styles.noticeTitle}>Deployment configuration required</Text><Text style={styles.noticeBody}>This environment needs the Supabase URL and public publishable key.</Text></View> : <>
            <View style={styles.fieldGroup}><Text style={styles.label}>{t('auth.email')}</Text><Field accessibilityLabel={t('auth.email')} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="you@example.com" value={email} onChangeText={setEmail} /></View>
            {mode !== 'forgot' ? <View style={styles.fieldGroup}><Text style={styles.label}>{t('auth.password')}</Text><Field accessibilityLabel={t('auth.password')} autoCapitalize="none" autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'} placeholder={mode === 'sign-in' ? t('auth.passwordPlaceholder') : t('auth.newPasswordPlaceholder')} secureTextEntry value={password} onChangeText={setPassword} /></View> : null}

            {mode === 'sign-up' && <SelectField label={question} value={source} onChange={setSource}
              options={['', ...channels].map(value => ({value, label: value === 'referral' ? referral : value === 'other' ? other : value || skip}))} />}
            {mode === 'forgot' ? <Button disabled={submitting || !email.trim()} onPress={() => void requestReset()}>{submitting ? t('auth.wait') : t('auth.sendReset')}</Button> : <Button disabled={submitting || !email || !password} onPress={() => void submit()}>{submitting ? t('auth.wait') : mode === 'sign-in' ? t('auth.signInButton') : t('auth.createButton')}</Button>}
            {messageContext === 'password' ? <ActionFeedback message={message} onDismiss={(shown) => setMessage((current) => current === shown ? '' : current)} tone={messageTone} /> : null}
            {mode === 'forgot' ? <Button secondary onPress={() => { setMode('sign-in'); setMessage(null); }}>{t('auth.backToSignIn')}</Button> : null}
            {mode === 'sign-in' ? <><Pressable accessibilityRole="button" onPress={() => { setMode('forgot'); setMessage(null); }}><Text style={styles.forgotLink}>{t('auth.forgotPassword')}</Text></Pressable><View style={styles.or}><View style={styles.orLine} /><Text style={styles.orText}>{t('auth.passwordless')}</Text><View style={styles.orLine} /></View><Button disabled={submitting || !email} secondary onPress={() => void sendMagicLink()}>{t('auth.magicLink')}</Button>{messageContext === 'magic' ? <ActionFeedback message={message} onDismiss={(shown) => setMessage((current) => current === shown ? '' : current)} tone={messageTone} /> : null}</> : null}
            {mode !== 'forgot' && Platform.OS !== 'ios' ? <><GoogleSignIn disabled={submitting} label={t('auth.googleButton')} onPress={() => void openGoogle()} />{messageContext === 'google' ? <ActionFeedback message={message} onDismiss={(shown) => setMessage((current) => current === shown ? '' : current)} tone={messageTone} /> : null}<Text style={styles.googleBody}>{t('auth.googleHint')}</Text></> : null}
          </>}
          <Text style={styles.security}>{t('auth.security')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}><Pressable accessibilityRole="link" onPress={() => void Linking.openURL(legalAgreementUrl(language, 'terms'))}><Text style={styles.privacyLink}>{t('legal.terms')}</Text></Pressable><Pressable accessibilityRole="link" onPress={() => void Linking.openURL(privacyNoticeUrl(language, 'app'))}><Text style={styles.privacyLink}>{t('legal.privacyNotice')}</Text></Pressable><Pressable accessibilityRole="link" onPress={() => void Linking.openURL(storageNoticeUrl(language))}><Text style={styles.privacyLink}>{t('legal.storageDetails')}</Text></Pressable></View>
        </Panel>
      </KeyboardAvoidingView>
      {Platform.OS === 'web' && mode === 'sign-in' && (
        <nav style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 20, padding: 16 }}>
          <a style={publicLink} href="https://masterclassio.com/resources/">{library}</a>
          <a style={publicLink} href={'https://masterclassio.com/education/?lang=' + language}>{teachers}</a>
        </nav>
      )}
    </SafeAreaView>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { minHeight: '100%', backgroundColor: colors.canvas }, safe: { width: '100%', maxWidth: 1160, alignSelf: 'center', paddingHorizontal: 24, paddingBottom: 38 }, topbar: { minHeight: 76, flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }, topbarActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 12 }, logo: { width: 148, height: 52 },
  layout: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 70, minHeight: 650, paddingVertical: 36 }, layoutCompact: { flexDirection: 'column', alignItems: 'stretch', gap: 28, paddingTop: 24 }, story: { flex: 1, minWidth: 0 }, storyEyebrow: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1.3, marginBottom: 14 }, storyTitle: { color: colors.ink, fontSize: 48, lineHeight: 54, fontWeight: '900', letterSpacing: -1.7 }, storyBody: { color: colors.muted, fontSize: 17, lineHeight: 27, marginTop: 18, maxWidth: 570 }, promiseList: { marginTop: 34, gap: 18 }, promise: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' }, promiseNumber: { width: 34, height: 34, borderRadius: 17, textAlign: 'center', lineHeight: 34, backgroundColor: colors.primarySoft, color: colors.primary, fontSize: 10, fontWeight: '900' }, promiseCopy: { flex: 1 }, promiseTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' }, promiseBody: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  card: { flexGrow: 0, flexShrink: 0, maxWidth: 480, width: '100%', gap: 13, padding: 30, borderRadius: 24, shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } }, cardCompact: { alignSelf: 'center' }, modeTabs: { flexDirection: 'row', backgroundColor: colors.surfaceSoft, borderRadius: 12, padding: 4, marginBottom: 8 }, modeTab: { flex: 1, borderRadius: 9, paddingVertical: 10, alignItems: 'center' }, modeActive: { backgroundColor: colors.surface }, modeText: { color: colors.muted, fontSize: 12, fontWeight: '800' }, modeTextActive: { color: colors.ink }, title: { color: colors.ink, fontSize: 28, fontWeight: '900', textAlign: 'center' }, intro: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center', marginBottom: 4 }, fieldGroup: { gap: 6 }, label: { color: colors.ink, fontSize: 11, fontWeight: '800' }, messageBox: { backgroundColor: colors.warningSoft, borderRadius: 10, padding: 11 }, message: { color: colors.warning, fontSize: 12, lineHeight: 18 }, configNotice: { backgroundColor: colors.warningSoft, borderRadius: 12, padding: 15 }, noticeTitle: { color: colors.warning, fontWeight: '800', marginBottom: 5 }, noticeBody: { color: colors.warning, lineHeight: 20 },
  or: { flexDirection: 'row', alignItems: 'center', gap: 9, marginVertical: 2 }, orLine: { height: 1, backgroundColor: colors.line, flex: 1 }, orText: { color: colors.subtle, fontSize: 8, fontWeight: '900', letterSpacing: 0.6 }, googleNotice: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: colors.canvas, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.line }, googleIcon: { width: 28, height: 28, borderRadius: 14, textAlign: 'center', lineHeight: 28, color: '#4285F4', backgroundColor: colors.surface, fontWeight: '900' }, googleTitle: { color: colors.ink, fontSize: 11, fontWeight: '800' }, googleBody: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 2 }, security: { color: colors.subtle, fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 2 },
  forgotLink: { color: colors.primary, fontSize: 12, fontWeight: '800', textAlign: 'right', paddingVertical: 8 },
  privacyLink: { color: colors.primary, fontSize: 11, fontWeight: '800', textAlign: 'center', paddingVertical: 8 },
});
