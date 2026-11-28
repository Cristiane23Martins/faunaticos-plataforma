import * as React from "react"
import { addPropertyControls, ControlType, RenderTarget } from "framer"

// ================== Supabase (REST) ==================
// Configure com os dados do SEU projeto Supabase (Project Settings → API).
// A chave publicável foi feita para ficar no front-end: quem protege os dados são as políticas RLS (veja supabase/schema.sql).
const SB = "https://SEU-PROJETO.supabase.co"
const KEY = "SUA_CHAVE_PUBLICAVEL"
const SKEY = "faunaticos-sessao"

type Sess = { access_token: string; refresh_token: string; expires_at: number; email: string; uid: string }

function decode(token: string): any {
    try {
        const p = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")
        const json = decodeURIComponent(atob(p).split("").map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2)).join(""))
        return JSON.parse(json)
    } catch (e) { return {} }
}
function makeSess(access_token: string, refresh_token: string, expires_at?: number): Sess {
    const claims = decode(access_token)
    return { access_token, refresh_token, expires_at: expires_at || claims.exp || 0, email: String(claims.email || "").toLowerCase(), uid: claims.sub || "" }
}
function loadSess(): Sess | null { try { const r = window.localStorage.getItem(SKEY); return r ? JSON.parse(r) : null } catch (e) { return null } }
function saveSess(s: Sess) { try { window.localStorage.setItem(SKEY, JSON.stringify(s)) } catch (e) {} }
function clearSess() { try { window.localStorage.removeItem(SKEY) } catch (e) {} }

function traduz(msg: string): string {
    const m = (msg || "").toLowerCase()
    if (m.indexOf("invalid login credentials") >= 0) return "E-mail ou senha incorretos."
    if (m.indexOf("email not confirmed") >= 0) return "Confirme seu e-mail pelo link que enviamos antes de entrar."
    if (m.indexOf("database error saving new user") >= 0 || m.indexOf("acesso_nao_liberado") >= 0) return "Este e-mail ainda não foi liberado. Fale com o adestrador."
    if (m.indexOf("already registered") >= 0 || m.indexOf("already been registered") >= 0) return "Este e-mail já tem cadastro. Use Entrar ou Esqueci minha senha."
    if (m.indexOf("at least 6") >= 0 || m.indexOf("password should") >= 0) return "A senha precisa ter pelo menos 6 caracteres."
    if (m.indexOf("rate limit") >= 0 || m.indexOf("security purposes") >= 0) return "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo."
    if (m.indexOf("same password") >= 0 || m.indexOf("different from the old") >= 0) return "A nova senha precisa ser diferente da anterior."
    if (m.indexOf("jwt expired") >= 0) return "Sua sessão expirou. Entre de novo."
    if (m.indexOf("failed to fetch") >= 0) return "Sem conexão com o servidor. Verifique a internet."
    if (m.indexOf("duplicate key") >= 0) return "Esse registro já existe."
    if (m.indexOf("row-level security") >= 0 || m.indexOf("sem_permissao") >= 0) return "Você não tem permissão para isso."
    if (m.indexOf("ja_tem_login") >= 0) return "Esse e-mail já tem login. Use \"Gerar nova senha\" na lista."
    if (m.indexOf("email_em_uso") >= 0) return "Esse e-mail já está sendo usado por outra pessoa."
    if (m.indexOf("email_invalido") >= 0) return "Confira o e-mail digitado."
    return msg || "Algo deu errado. Tente novamente."
}

async function auth(path: string, body: any, token?: string, method = "POST"): Promise<any> {
    const headers: any = { apikey: KEY, "Content-Type": "application/json" }
    if (token) headers.Authorization = "Bearer " + token
    const r = await fetch(SB + "/auth/v1/" + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
    const txt = await r.text()
    let j: any = {}
    try { j = txt ? JSON.parse(txt) : {} } catch (e) {}
    if (!r.ok) throw new Error(traduz(j.msg || j.error_description || j.message || j.error || txt))
    return j
}

async function validSess(): Promise<Sess | null> {
    const s = loadSess()
    if (!s) return null
    if (s.expires_at * 1000 - Date.now() > 60000) return s
    try {
        const j = await auth("token?grant_type=refresh_token", { refresh_token: s.refresh_token })
        const n = makeSess(j.access_token, j.refresh_token, j.expires_at)
        saveSess(n)
        return n
    } catch (e) { clearSess(); return null }
}

async function db(method: string, path: string, body?: any, prefer?: string): Promise<any> {
    const s = await validSess()
    if (!s) { throw new Error("SEM_SESSAO") }
    const headers: any = { apikey: KEY, Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" }
    if (prefer) headers.Prefer = prefer
    const r = await fetch(SB + "/rest/v1/" + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
    const txt = await r.text()
    let j: any = null
    try { j = txt ? JSON.parse(txt) : null } catch (e) {}
    if (!r.ok) throw new Error(traduz((j && (j.message || j.msg)) || txt))
    return j
}
type Acesso = { papel: string; trocar_senha: boolean; nome: string } | null
const meuAcesso = async (): Promise<Acesso> => { const a = await db("POST", "rpc/meu_acesso", {}); return a || null }
const papelAtual = async (): Promise<string | null> => { const a = await meuAcesso(); return a ? a.papel : null }
async function loginSenha(email: string, senha: string): Promise<Sess> {
    const j = await auth("token?grant_type=password", { email: email.trim().toLowerCase(), password: senha })
    const s = makeSess(j.access_token, j.refresh_token, j.expires_at)
    saveSess(s)
    return s
}
// troca senha (e opcionalmente e-mail) da pessoa logada e renova a sessão
async function atualizarConta(novaSenha: string, novoEmail?: string): Promise<void> {
    const s = await validSess()
    if (!s) throw new Error("Sua sessão expirou. Entre de novo.")
    await auth("user", { password: novaSenha }, s.access_token, "PUT")
    await db("POST", "rpc/senha_trocada", {})
    const destinoEmail = (novoEmail || "").trim().toLowerCase()
    if (destinoEmail && destinoEmail !== s.email) {
        await db("POST", "rpc/alterar_meu_email", { p_novo: destinoEmail })
        await loginSenha(destinoEmail, novaSenha)
    } else {
        await loginSenha(s.email, novaSenha)
    }
}
const enc = encodeURIComponent
if (typeof document !== "undefined") { try { const metas: [string, string][] = [["theme-color", "#0B5E26"], ["apple-mobile-web-app-capable", "yes"], ["mobile-web-app-capable", "yes"], ["apple-mobile-web-app-title", "Faunáticos"], ["apple-mobile-web-app-status-bar-style", "black-translucent"]]; metas.forEach(([n, c]) => { if (!document.querySelector('meta[name="' + n + '"]')) { const m = document.createElement("meta"); m.name = n; m.content = c; document.head.appendChild(m) } }) } catch (e) {} }
if (typeof document !== "undefined") { try { document.documentElement.lang = "pt-BR"; document.documentElement.setAttribute("translate", "no") } catch (e) {} }
const verCred = () => {}

// ================== Visual ==================
const C = { green: "#0B5E26", deep: "#0A2E15", lime: "#D2DE8E", blue: "#2A4FA8", orange: "#F7861F", cream: "#FBF6EA", ink: "#12301C", muted: "#2E4A35", white: "#FFFFFF", soft: "#5E7363", red: "#9A3B1E", line: "#E6EEC4" }
const DISPLAY = '"Anton", Impact, sans-serif'
const BODY = '"Poppins", system-ui, sans-serif'
const btn = (bg: string, fg: string, border?: string): React.CSSProperties => ({ fontFamily: BODY, fontWeight: 700, fontSize: 15, padding: "12px 20px", borderRadius: 999, border: "2px solid " + (border || bg), background: bg, color: fg, cursor: "pointer", minHeight: 44 })
const small: React.CSSProperties = { fontFamily: BODY, fontWeight: 600, fontSize: 13, padding: "6px 12px", borderRadius: 999, border: "1.5px solid " + C.lime, background: C.white, color: C.green, cursor: "pointer", minHeight: 32 }
const field: React.CSSProperties = { fontFamily: BODY, fontSize: 15, padding: "11px 12px", borderRadius: 12, border: "2px solid " + C.lime, background: C.white, color: C.ink, outline: "none", width: "100%", boxSizing: "border-box", marginTop: 4 }
const lbl: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 600, color: C.muted }
const card: React.CSSProperties = { background: C.white, border: "2px solid " + C.lime, borderRadius: 24, padding: 24, display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }
const h2: React.CSSProperties = { fontFamily: DISPLAY, fontWeight: 400, fontSize: 34, lineHeight: 1.05, color: C.green, textTransform: "uppercase", margin: 0 }
const kicker: React.CSSProperties = { fontSize: 12, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: C.blue }
const stack = (gap: number): React.CSSProperties => ({ display: "flex", flexDirection: "column", gap })

function pad(n: number) { return n < 10 ? "0" + n : String(n) }
function fmt(sec: number) { const s = Math.max(0, Math.floor(sec)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return h > 0 ? h + ":" + pad(m) + ":" + pad(r) : pad(m) + ":" + pad(r) }
function fmtDur(sec: number) { const m = Math.round(sec / 60); if (m < 1) return Math.max(1, Math.round(sec)) + " s"; if (m >= 60) { const h = Math.floor(m / 60), r = m % 60; return r ? h + " h " + r + " min" : h + " h" } return m + " min" }
function fmtDate(iso: string) { try { const d = new Date(iso); return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) } catch (e) { return "" } }
function ytId(url: string) {
    if (!url) return ""
    const m = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([A-Za-z0-9_-]{11})/)
    if (m) return m[1]
    return /^[A-Za-z0-9_-]{11}$/.test(url.trim()) ? url.trim() : ""
}
function Check() { return <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg> }
function go(path: string) { if (typeof window !== "undefined") window.location.href = path }
function destino(papel: string | null) { return papel === "adm" || papel === "adestrador" ? "/painel" : "/area-do-aluno" }

function Msg({ kind, children }: { kind: "erro" | "ok" | "info"; children: React.ReactNode }) {
    const bg = kind === "erro" ? "#FBE9E4" : kind === "ok" ? "#E7F2DA" : C.cream
    const fg = kind === "erro" ? C.red : C.green
    return <div role={kind === "erro" ? "alert" : "status"} style={{ background: bg, color: fg, borderRadius: 12, padding: "10px 14px", fontSize: 14, fontWeight: 600, lineHeight: 1.5 }}>{children}</div>
}
function Loading({ text = "Carregando…" }: { text?: string }) { return <div style={{ padding: 40, textAlign: "center", color: C.muted, fontFamily: BODY }}>{text}</div> }

// ================== RASCUNHO + POLÍTICA (não perder o que foi digitado) ==================
function lerRascunho(chave: string): any { try { const r = window.sessionStorage.getItem(chave); return r ? JSON.parse(r) : null } catch (e) { return null } }
function salvarRascunho(chave: string, v: any) { try { window.sessionStorage.setItem(chave, JSON.stringify(v)) } catch (e) {} }
function apagarRascunho(chave: string) { try { window.sessionStorage.removeItem(chave) } catch (e) {} }

function PoliticaModal({ onClose }: { onClose: () => void }) {
    React.useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
        window.addEventListener("keydown", esc)
        const ov = document.body.style.overflow
        document.body.style.overflow = "hidden"
        return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = ov }
    }, [onClose])
    return (
        <div role="dialog" aria-modal="true" aria-label="Política de Privacidade" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(10, 30, 15, 0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12, boxSizing: "border-box", fontFamily: BODY }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "min(760px, 100%)", height: "min(90vh, 900px)", background: C.cream, borderRadius: 22, overflow: "hidden", display: "flex", flexDirection: "column", boxShadow: "0 20px 60px rgba(0,0,0,0.3)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 16px", borderBottom: "1px solid " + C.lime, background: C.white }}>
                    <strong style={{ fontSize: 16, color: C.ink }}>Política de Privacidade</strong>
                    <button type="button" onClick={onClose} style={{ ...btn(C.orange, C.deep), padding: "8px 16px", fontSize: 14 }}>Voltar ao formulário</button>
                </div>
                <iframe src="/privacidade" title="Política de Privacidade" style={{ flex: 1, width: "100%", border: 0, background: C.white }} />
            </div>
        </div>
    )
}
function LinkPolitica({ abrir, style, children }: { abrir: () => void; style?: React.CSSProperties; children: React.ReactNode }) {
    return <a href="/privacidade" onClick={(e) => { e.preventDefault(); e.stopPropagation(); abrir() }} style={style}>{children}</a>
}

// ================== TELA: ENTRAR ==================
const RASC_PRIMEIRO = "faunaticos-rascunho-primeiro-acesso"
function TelaEntrar() {
    type V = "login" | "primeira" | "nova"
    const [view, setView] = React.useState<V>("login")
    const [email, setEmail] = React.useState("")
    const [novoEmail, setNovoEmail] = React.useState("")
    const [senha, setSenha] = React.useState("")
    const [senha2, setSenha2] = React.useState("")
    const [busy, setBusy] = React.useState(false)
    const [erro, setErro] = React.useState("")
    const [ok, setOk] = React.useState("")
    const [ready, setReady] = React.useState(false)
    const [nome, setNome] = React.useState("")
    const [apelido, setApelido] = React.useState("")
    const [aceite, setAceite] = React.useState(false)
    const [verPolitica, setVerPolitica] = React.useState(false)

    React.useEffect(() => {
        if (view === "primeira") salvarRascunho(RASC_PRIMEIRO, { apelido, novoEmail, aceite })
    }, [view, apelido, novoEmail, aceite])

    const seguir = async () => {
        const a = await meuAcesso()
        if (!a) { clearSess(); setErro("Seu acesso não está ativo. Fale com o adestrador."); setReady(true); setBusy(false); return }
        if (a.trocar_senha) {
            const s = loadSess()
            const r = lerRascunho(RASC_PRIMEIRO)
            setNome(a.nome || ""); setApelido(r && r.apelido ? r.apelido : ((a as any).apelido || "")); setNovoEmail(r && r.novoEmail ? r.novoEmail : (s ? s.email : "")); setAceite(!!(r && r.aceite)); setSenha(""); setSenha2("")
            setView("primeira"); setReady(true); setBusy(false); return
        }
        go(destino(a.papel))
    }

    React.useEffect(() => {
        (async () => {
            const h = window.location.hash ? window.location.hash.slice(1) : ""
            const q = new URLSearchParams(h)
            const search = new URLSearchParams(window.location.search)
            if (q.get("error") || q.get("error_description")) {
                const d = q.get("error_description") || ""
                setErro(d.toLowerCase().indexOf("expired") >= 0 ? "Esse link expirou ou já foi usado. Peça uma nova senha ao adestrador." : traduz(d))
                window.history.replaceState(null, "", window.location.pathname)
                setReady(true); return
            }
            if (q.get("access_token")) {
                saveSess(makeSess(q.get("access_token") || "", q.get("refresh_token") || "", Number(q.get("expires_at")) || undefined))
                window.history.replaceState(null, "", window.location.pathname)
                const t = q.get("type") || ""
                if (t === "invite" || t === "recovery") { setView("nova"); setReady(true); return }
                try { await seguir(); return } catch (e) {}
            }
            if (search.get("sair") !== null) { clearSess(); setReady(true); return }
            const s = await validSess()
            if (s) { try { await seguir(); return } catch (e) {} }
            setReady(true)
        })()
    }, [])

    const doLogin = async () => {
        setBusy(true); setErro("")
        try { await loginSenha(email, senha); await seguir() } catch (e: any) { setErro(e.message); setBusy(false) }
    }
    const doNovaSenha = async (trocaEmail: boolean) => {
        if (senha.length < 6) { setErro("A senha precisa ter pelo menos 6 caracteres."); return }
        if (senha !== senha2) { setErro("As senhas não são iguais."); return }
        if (trocaEmail && !aceite) { setErro("Para continuar, aceite a Política de Privacidade."); return }
        setBusy(true); setErro("")
        try {
            await atualizarConta(senha, trocaEmail ? novoEmail : undefined)
            if (trocaEmail) { try { await db("POST", "rpc/aceitar_privacidade", {}) } catch (e) {} }
            if (trocaEmail && apelido.trim()) { try { await db("POST", "rpc/definir_apelido", { p_apelido: apelido.trim() }) } catch (e) {} }
            const p = await papelAtual()
            apagarRascunho(RASC_PRIMEIRO)
            setOk("Tudo certo! Entrando…")
            setTimeout(() => go(destino(p)), 700)
        } catch (e: any) { setErro(e.message); setBusy(false) }
    }

    if (!ready) return <Loading />

    const titulo = view === "login" ? "Entrar" : view === "primeira" ? "Primeiro acesso" : "Crie sua senha"
    const sub = view === "login" ? "Use o e-mail e a senha que você recebeu do adestrador."
        : view === "primeira" ? "Boas-vindas! Antes de começar, diga como quer ser chamado(a) e crie uma senha só sua. Se quiser, troque também o e-mail de acesso."
        : "Escolha uma senha com pelo menos 6 caracteres."

    return (
        <div style={{ ...card, width: "100%", maxWidth: 440, margin: "0 auto", boxSizing: "border-box", padding: 32, gap: 18, fontFamily: BODY, color: C.ink }}>
            <div style={stack(6)}>
                <div style={kicker}>Área do aluno</div>
                <h1 style={{ ...h2, fontSize: 40 }}>{titulo}</h1>
                <p style={{ margin: 0, fontSize: 15, color: C.muted, lineHeight: 1.6 }}>{sub}</p>
            </div>
            {erro ? <Msg kind="erro">{erro}</Msg> : null}
            {ok ? <Msg kind="ok">{ok}</Msg> : null}
            {view === "login" ? (
                <form onSubmit={(e) => { e.preventDefault(); if (!busy) doLogin() }} style={stack(14)}>
                    <label style={lbl}>E-mail<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={field} /></label>
                    <label style={lbl}>Senha<input type="password" required autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} style={field} /></label>
                    <button type="submit" disabled={busy} style={{ ...btn(C.orange, C.deep), width: "100%", opacity: busy ? 0.6 : 1 }}>{busy ? "Entrando…" : "Entrar"}</button>
                    <p style={{ margin: 0, fontSize: 13, color: C.soft, textAlign: "center", lineHeight: 1.5 }}>Esqueceu a senha? Fale com o adestrador para receber uma nova.</p>
                    <LinkPolitica abrir={() => setVerPolitica(true)} style={{ fontSize: 13, color: C.soft, textAlign: "center", textDecoration: "underline", textUnderlineOffset: 3 }}>Política de Privacidade</LinkPolitica>
                </form>
            ) : (
                <form onSubmit={(e) => { e.preventDefault(); if (!busy) doNovaSenha(view === "primeira") }} style={stack(14)}>
                    {view === "primeira" ? <label style={lbl}>Como você gostaria de ser chamado(a)?<input maxLength={40} autoComplete="nickname" value={apelido} onChange={(e) => setApelido(e.target.value)} placeholder="Ex.: Cris" style={field} /><span style={{ display: "block", fontWeight: 400, fontSize: 12, color: C.soft, marginTop: 4 }}>É assim que o app vai te cumprimentar. Dá para mudar depois em Minha conta.</span></label> : null}
                    {view === "primeira" ? <label style={lbl}>Seu e-mail de acesso<input type="email" required autoComplete="email" value={novoEmail} onChange={(e) => setNovoEmail(e.target.value)} style={field} /><span style={{ display: "block", fontWeight: 400, fontSize: 12, color: C.soft, marginTop: 4 }}>Pode manter o atual ou trocar por outro que você usa.</span></label> : null}
                    <label style={lbl}>Nova senha<input type="password" required autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} style={field} /></label>
                    <label style={lbl}>Confirme a nova senha<input type="password" required autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} style={field} /></label>
                    {view === "primeira" ? <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, color: C.ink, lineHeight: 1.5, cursor: "pointer" }}><input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18, accentColor: C.green, flexShrink: 0 }} /><span>Li e concordo com a <LinkPolitica abrir={() => setVerPolitica(true)} style={{ color: C.green, fontWeight: 600 }}>Política de Privacidade</LinkPolitica> e com o uso dos meus dados para acompanhar meus treinos.</span></label> : null}
                    <button type="submit" disabled={busy || (view === "primeira" && !aceite)} style={{ ...btn(C.orange, C.deep), width: "100%", opacity: busy || (view === "primeira" && !aceite) ? 0.6 : 1 }}>{busy ? "Salvando…" : "Salvar e entrar"}</button>
                </form>
            )}
            {verPolitica ? <PoliticaModal onClose={() => setVerPolitica(false)} /> : null}
        </div>
    )
}

// ================== MINHA CONTA ==================
function MinhaConta({ email, onClose }: { email: string; onClose: () => void }) {
    const [novoEmail, setNovoEmail] = React.useState(email)
    const [senhaAtual, setSenhaAtual] = React.useState("")
    const [senha, setSenha] = React.useState("")
    const [senha2, setSenha2] = React.useState("")
    const [busy, setBusy] = React.useState(false)
    const [erro, setErro] = React.useState("")
    const [ok, setOk] = React.useState("")
    const salvarEmail = async () => {
        setErro(""); setOk("")
        const e = novoEmail.trim().toLowerCase()
        if (e === email) { setErro("Esse já é o seu e-mail atual."); return }
        setBusy(true)
        try {
            await loginSenha(email, senhaAtual)
            await db("POST", "rpc/alterar_meu_email", { p_novo: e })
            await loginSenha(e, senhaAtual)
            setOk("E-mail alterado! Use " + e + " no próximo login.")
            setTimeout(() => window.location.reload(), 1200)
        } catch (err: any) { setErro(err.message) }
        setBusy(false)
    }
    const salvarSenha = async () => {
        setErro(""); setOk("")
        if (senha.length < 6) { setErro("A senha precisa ter pelo menos 6 caracteres."); return }
        if (senha !== senha2) { setErro("As senhas não são iguais."); return }
        setBusy(true)
        try { await atualizarConta(senha); setOk("Senha alterada!"); setSenha(""); setSenha2("") } catch (err: any) { setErro(err.message) }
        setBusy(false)
    }
    return (
        <div style={{ ...card, border: "2px solid " + C.orange }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <span style={{ fontSize: 20, fontWeight: 700, color: C.green }}>Minha conta</span>
                <button type="button" onClick={onClose} style={small}>Fechar</button>
            </div>
            {erro ? <Msg kind="erro">{erro}</Msg> : null}
            {ok ? <Msg kind="ok">{ok}</Msg> : null}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 20 }}>
                <form onSubmit={(e) => { e.preventDefault(); if (!busy) salvarEmail() }} style={{ flex: "1 1 260px", ...stack(10) }}>
                    <span style={{ fontWeight: 700 }}>Alterar e-mail</span>
                    <label style={lbl}>Novo e-mail<input type="email" required value={novoEmail} onChange={(e) => setNovoEmail(e.target.value)} style={field} /></label>
                    <label style={lbl}>Sua senha atual<input type="password" required autoComplete="current-password" value={senhaAtual} onChange={(e) => setSenhaAtual(e.target.value)} style={field} /></label>
                    <button type="submit" disabled={busy} style={btn(C.green, C.white)}>Salvar e-mail</button>
                </form>
                <form onSubmit={(e) => { e.preventDefault(); if (!busy) salvarSenha() }} style={{ flex: "1 1 260px", ...stack(10) }}>
                    <span style={{ fontWeight: 700 }}>Alterar senha</span>
                    <label style={lbl}>Nova senha<input type="password" required autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} style={field} /></label>
                    <label style={lbl}>Confirme a nova senha<input type="password" required autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} style={field} /></label>
                    <button type="submit" disabled={busy} style={btn(C.green, C.white)}>Salvar senha</button>
                </form>
            </div>
        </div>
    )
}

// ================== Barra do usuário ==================
function Barra({ email, papel, onde }: { email: string; papel: string | null; onde: "area" | "painel" }) {
    const staff = papel === "adm" || papel === "adestrador"
    const nomePapel = papel === "adm" ? "Administradora" : papel === "adestrador" ? "Adestrador" : "Aluno"
    const [conta, setConta] = React.useState(false)
    return (
        <div style={stack(12)}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", background: C.white, border: "2px solid " + C.lime, borderRadius: 18, padding: "10px 14px" }}>
                <span style={{ fontSize: 14, color: C.muted, wordBreak: "break-all" }}>Logado como <strong style={{ color: C.green }}>{email}</strong> · {nomePapel}</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {staff && onde === "area" ? <a href="/painel" style={{ ...small, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>Painel do adestrador</a> : null}
                    {onde === "painel" ? <a href="/area-do-aluno" style={{ ...small, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>Ver área do aluno</a> : null}
                    <button type="button" aria-expanded={conta} onClick={() => setConta((c) => !c)} style={small}>Minha conta</button>
                    <button type="button" onClick={async () => { const s = loadSess(); if (s) { try { await auth("logout", {}, s.access_token) } catch (e) {} } clearSess(); go("/entrar") }} style={{ ...small, color: C.red }}>Sair</button>
                </div>
            </div>
            {conta ? <MinhaConta email={email} onClose={() => setConta(false)} /> : null}
        </div>
    )
}

// ================== Guarda de acesso ==================
function useGuard(staffOnly: boolean) {
    const [st, setSt] = React.useState<{ ready: boolean; sess: Sess | null; papel: string | null; erro: string; nome?: string; foto?: string; apelido?: string }>({ ready: false, sess: null, papel: null, erro: "" })
    React.useEffect(() => {
        (async () => {
            const s = await validSess()
            if (!s) { go("/entrar"); return }
            try {
                const a = await meuAcesso()
                const p = a ? a.papel : null
                if (!p) { setSt({ ready: true, sess: s, papel: null, erro: "Seu acesso não está ativo. Fale com o adestrador." }); return }
                if (a && a.trocar_senha) { go("/entrar"); return }
                if (staffOnly && p === "aluno") { go("/area-do-aluno"); return }
                setSt({ ready: true, sess: s, papel: p, erro: "", nome: (a && a.nome) || "", foto: (a && (a as any).foto_url) || "", apelido: (a && (a as any).apelido) || "" })
            } catch (e: any) {
                if (e.message === "SEM_SESSAO") { go("/entrar"); return }
                setSt({ ready: true, sess: s, papel: null, erro: e.message })
            }
        })()
    }, [])
    return { ...st, setFoto: (fo: string) => setSt((x) => ({ ...x, foto: fo })), setApelido: (ap: string) => setSt((x) => ({ ...x, apelido: ap })) }
}

// ================== TELA: ÁREA DO ALUNO ==================
type Aula = { id: string; titulo: string; descricao: string; youtube_url: string; ordem: number; trilha_id?: string | null }
type Trilha = { id: string; titulo: string; descricao: string; ordem: number }
type Exe = { id: string; titulo: string; instrucoes: string; minutos: number; ordem: number; comando: string; video_url?: string; trilha_id?: string | null }
type Cao = { id: string; nome: string; dono: string; foto_url?: string }
type Prog = { cao_id: string; exercicio_id: string; concluido: boolean }
type Treino = { id: string; cao_id: string; exercicio_id: string; segundos: number; nota: string; data: string }

// ================== APP (layout de aplicativo) ==================
async function sair() { const s = loadSess(); if (s) { try { await auth("logout", {}, s.access_token) } catch (e) {} } clearSess(); go("/entrar") }

type Aba = { id: string; label: string; icon: string }
const TABS_ALUNO: Aba[] = [{ id: "inicio", label: "Início", icon: "casa" }, { id: "aulas", label: "Aulas", icon: "play" }, { id: "eventos", label: "Eventos", icon: "calendario" }, { id: "treino", label: "Treino", icon: "relogio" }, { id: "comunidade", label: "Comunidade", icon: "comunidade" }]
const TABS_PAINEL: Aba[] = [{ id: "evolucao", label: "Evolução", icon: "grafico" }, { id: "alunos", label: "Alunos", icon: "pessoas" }, { id: "conteudo", label: "Conteúdo", icon: "livro" }, { id: "comunidade", label: "Comunidade", icon: "comunidade" }]

function Icone({ nome, size = 24 }: { nome: string; size?: number }) {
    const p: Record<string, React.ReactNode> = {
        casa: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
        play: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 9.5v5l4.5-2.5z" /></>,
        relogio: <><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2" /><path d="M9.5 2.5h5" /></>,
        pata: <><circle cx="6.5" cy="10" r="1.8" /><circle cx="10" cy="6" r="1.8" /><circle cx="14" cy="6" r="1.8" /><circle cx="17.5" cy="10" r="1.8" /><path d="M7.5 17.5c0-3 2-5.5 4.5-5.5s4.5 2.5 4.5 5.5c0 1.6-1.2 2.5-2.6 2.5-.8 0-1.3-.4-1.9-.4s-1.1.4-1.9.4c-1.4 0-2.6-.9-2.6-2.5z" /></>,
        pessoa: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></>,
        grafico: <><path d="M4 20V11" /><path d="M10 20V5" /><path d="M16 20v-6" /><path d="M2 20h20" /></>,
        pessoas: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M18 14.2c2.1.7 3.5 2.8 3.5 5.8" /></>,
        livro: <><path d="M4 19.5V5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2z" /><path d="M8 7h8" /></>,
        celular: <><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M11 18h2" /></>,
        calendario: <><rect x="3" y="4.5" width="18" height="16.5" rx="2.5" /><path d="M3 9.5h18" /><path d="M8 2.5v4" /><path d="M16 2.5v4" /><path d="M7.5 13.5h3" /></>,
        comunidade: <><path d="M3.5 6.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-3.5 3v-3a2 2 0 0 1-2-2z" /><path d="M18 9.5h.5a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2v2.5l-3-2.5H12a2 2 0 0 1-2-1.5" /></>,
        menu: <><path d="M4 6.5h16" /><path d="M4 12h16" /><path d="M4 17.5h16" /></>,
        chevron: <path d="M9 5l7 7-7 7" />,
        escudo: <><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></>,
        suporte: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="13" width="4.5" height="6.5" rx="1.6" /><rect x="16.5" y="13" width="4.5" height="6.5" rx="1.6" /><path d="M19 19.5c0 1.6-1.8 2.3-4 2.3h-2.5" /></>,
        ajuda: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.8-.9 1.5v.4" /><path d="M12 16.8h.01" /></>,
        camera: <><path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></>,
        voltar: <path d="M15 5l-7 7 7 7" />,
        sair: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 16l-4-4 4-4" /><path d="M6 12h10" /></>,
    }
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{p[nome] || null}</svg>
}

function useWide() {
    const get = () => typeof window !== "undefined" && window.innerWidth >= 900
    const [w, setW] = React.useState(get)
    React.useEffect(() => { const h = () => setW(get()); window.addEventListener("resize", h); return () => window.removeEventListener("resize", h) }, [])
    return w
}

function AppShell({ nome, foto, titulo, sub, tabs, tab, ativa, onTab, onAvatar, onSuporte, lateral, children }: { nome: string; foto?: string; titulo: string; sub?: React.ReactNode; tabs: Aba[]; tab: string; ativa?: string; onTab: (t: string) => void; onAvatar?: () => void; onSuporte?: () => void; lateral?: React.ReactNode; children: React.ReactNode }) {
    const wide = useWide()
    const mainRef = React.useRef<HTMLDivElement>(null)
    const [selo, setSelo] = React.useState(0)
    React.useEffect(() => {
        const medir = () => { try { const el = document.getElementById("__framer-badge-container"); const filho = el && (el.querySelector("a") || el.firstElementChild); const r = filho ? (filho as HTMLElement).getBoundingClientRect() : null; setSelo(r && r.height > 0 ? Math.ceil(window.innerHeight - r.top) + 6 : 0) } catch (e) {} }
        medir(); const t1 = window.setTimeout(medir, 800), t2 = window.setTimeout(medir, 2500)
        window.addEventListener("resize", medir)
        return () => { window.clearTimeout(t1); window.clearTimeout(t2); window.removeEventListener("resize", medir) }
    }, [])
    React.useEffect(() => { const b = document.body; const prev = b.style.overflow; b.style.overflow = "hidden"; return () => { b.style.overflow = prev } }, [])
    React.useEffect(() => { if (mainRef.current) mainRef.current.scrollTop = 0 }, [tab])
    const h = new Date().getHours()
    const saud = (h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite") + (nome ? ", " + nome : "") + "!"
    const nav = tabs.map((t) => {
        const on = t.id === (ativa || tab)
        return (
            <button key={t.id} type="button" aria-current={on ? "page" : undefined} onClick={() => onTab(t.id)} style={wide
                ? { display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", borderRadius: 14, border: "none", background: on ? C.cream : "transparent", cursor: "pointer", fontFamily: BODY, textAlign: "left", width: "100%" }
                : { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "2px 0", border: "none", background: "none", cursor: "pointer", fontFamily: BODY, overflow: "visible" }}>
                <span style={{ display: "flex", alignItems: "center", justifyContent: "center", width: wide ? 40 : 54, height: 32, borderRadius: 999, background: on ? C.lime : "transparent", color: on ? C.deep : C.soft, transition: "background 0.2s" }}><Icone nome={t.icon} /></span>
                <span style={wide ? { fontSize: 15, fontWeight: on ? 700 : 500, color: on ? C.green : C.soft, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" } : { fontSize: 11, letterSpacing: "-0.01em", fontWeight: on ? 700 : 500, color: on ? C.green : C.soft, whiteSpace: "nowrap" }}>{t.label}</span>
            </button>
        )
    })
    return (
        <div style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex", flexDirection: wide ? "row" : "column", background: C.cream, fontFamily: BODY, color: C.ink }}>
            {wide ? (
                <nav aria-label="Navegação principal" style={{ width: 230, flexShrink: 0, overflowY: "auto", background: C.white, borderRight: "1.5px solid " + C.line, display: "flex", flexDirection: "column", gap: 6, padding: "24px 14px", boxSizing: "border-box" }}>
                    <div style={{ fontFamily: DISPLAY, fontSize: 28, color: C.green, padding: "0 12px 18px", letterSpacing: "0.02em" }}>FAUNÁTICOS</div>
                    {nav}
                    {lateral ? <div style={{ marginTop: "auto", paddingTop: 20 }}>{lateral}</div> : null}
                </nav>
            ) : null}
            <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
                <header style={{ flexShrink: 0, background: C.green, color: C.white, padding: wide ? "24px 36px" : "calc(14px + env(safe-area-inset-top)) 20px 22px", borderRadius: wide ? 0 : "0 0 26px 26px" }}>
                    <div style={{ maxWidth: 880, margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
                            <Avatar foto={foto} nome={nome} size={wide ? 60 : 54} onClick={onAvatar} />
                        <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 15, opacity: 0.85, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{saud}</div>
                            <h1 style={{ margin: 0, fontFamily: DISPLAY, fontWeight: 400, fontSize: wide ? 40 : 28, lineHeight: 1.1, textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", letterSpacing: "0.01em" }}>{titulo}</h1>
                            {sub ? <div style={{ fontSize: 13, opacity: 0.8, marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div> : null}
                        </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, flexShrink: 0 }}>
                            {onSuporte ? (
                                <button type="button" onClick={onSuporte} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, background: "none", border: "none", padding: 0, color: C.white, cursor: "pointer", fontFamily: BODY }}>
                                    <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(255,255,255,0.14)", border: "1.5px solid rgba(255,255,255,0.3)" }}><Icone nome="suporte" size={17} /></span>
                                    <span style={{ fontSize: 10, fontWeight: 600, lineHeight: 1 }}>Suporte</span>
                                </button>
                            ) : null}
                            <button type="button" aria-label="Menu" aria-current={(ativa || tab) === "menu" ? "page" : undefined} onClick={() => onTab("menu")} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, background: "none", border: "none", padding: 0, color: C.white, cursor: "pointer", fontFamily: BODY }}>
                                <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", background: (ativa || tab) === "menu" ? C.lime : "rgba(255,255,255,0.14)", color: (ativa || tab) === "menu" ? C.deep : C.white, border: "1.5px solid " + ((ativa || tab) === "menu" ? C.lime : "rgba(255,255,255,0.3)") }}><Icone nome="menu" size={16} /></span>
                                <span style={{ fontSize: 10, fontWeight: 600, lineHeight: 1 }}>Menu</span>
                            </button>
                        </div>
                    </div>
                </header>
                <main ref={mainRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", WebkitOverflowScrolling: "touch" } as React.CSSProperties}>
                    <div style={{ maxWidth: 880, margin: "0 auto", padding: wide ? "28px 36px 56px" : "20px 16px 36px", boxSizing: "border-box", ...stack(22) }}>{children}</div>
                </main>
                {!wide ? <nav aria-label="Navegação principal" style={{ flexShrink: 0, display: "flex", alignItems: "center", background: C.white, borderRadius: "26px 26px 0 0", padding: selo ? "8px 4px " + selo + "px" : "8px 4px calc(10px + env(safe-area-inset-bottom))", boxShadow: "0 -4px 18px rgba(10, 46, 21, 0.07)" }}>{nav}</nav> : null}
            </div>
        </div>
    )
}

function InstalarApp({ dispensavel }: { dispensavel?: boolean }) {
    const KEY_OCULTO = "faunaticos-instalar-oculto"
    const [oculto, setOculto] = React.useState(() => { try { return !!dispensavel && window.localStorage.getItem(KEY_OCULTO) === "1" } catch (e) { return false } })
    const [aberto, setAberto] = React.useState(false)
    const [evt, setEvt] = React.useState<any>(null)
    React.useEffect(() => { const h = (e: any) => { e.preventDefault(); setEvt(e) }; window.addEventListener("beforeinstallprompt", h); return () => window.removeEventListener("beforeinstallprompt", h) }, [])
    const standalone = typeof window !== "undefined" && ((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || (navigator as any).standalone)
    if (standalone || oculto) return null
    const ios = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent)
    return (
        <section aria-label="Adicionar à tela inicial" style={{ ...card, background: "#FFF4E8", border: "2px solid #F9D2A8" }}>
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                <span aria-hidden="true" style={{ width: 48, height: 48, flexShrink: 0, borderRadius: 14, background: C.orange, color: C.white, display: "flex", alignItems: "center", justifyContent: "center" }}><Icone nome="celular" /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 16, color: C.ink }}>Adicione à tela inicial</div>
                    <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.5 }}>Abra a Faunáticos como um app, com um toque.</div>
                </div>
                {dispensavel ? <button type="button" aria-label="Dispensar" onClick={() => { setOculto(true); try { window.localStorage.setItem(KEY_OCULTO, "1") } catch (e) {} }} style={{ background: "none", border: "none", fontSize: 24, lineHeight: 1, color: C.soft, cursor: "pointer", padding: 8, minWidth: 40, minHeight: 40 }}>×</button> : null}
            </div>
            {evt ? (
                <button type="button" onClick={async () => { try { evt.prompt(); await evt.userChoice } catch (e) {} setEvt(null) }} style={btn(C.orange, C.deep)}>Instalar agora</button>
            ) : aberto ? (
                <ol style={{ margin: 0, paddingLeft: 22, fontSize: 14, lineHeight: 1.8, color: C.ink }}>
                    {ios ? <><li>No Safari, toque em <strong>Compartilhar</strong> (o quadrado com a seta).</li><li>Escolha <strong>Adicionar à Tela de Início</strong>.</li><li>Toque em <strong>Adicionar</strong>.</li></>
                        : <><li>Toque nos <strong>três pontinhos</strong> do navegador.</li><li>Escolha <strong>Adicionar à tela inicial</strong> (ou <strong>Instalar app</strong>).</li><li>Confirme em <strong>Adicionar</strong>.</li></>}
                </ol>
            ) : (
                <button type="button" onClick={() => setAberto(true)} style={{ ...small, alignSelf: "flex-start" }}>Como fazer</button>
            )}
        </section>
    )
}

function Avatar({ foto, nome, size = 52, onClick }: { foto?: string; nome?: string; size?: number; onClick?: () => void }) {
    const [falhou, setFalhou] = React.useState(false)
    React.useEffect(() => setFalhou(false), [foto])
    const ini = ((nome || "").trim().charAt(0) || "?").toUpperCase()
    const inner = foto && !falhou ? <img src={foto} alt="" onError={() => setFalhou(true)} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : <span style={{ fontFamily: DISPLAY, fontSize: Math.round(size * 0.46), lineHeight: 1, color: C.deep }}>{ini}</span>
    const st: React.CSSProperties = { width: size, height: size, borderRadius: 999, overflow: "hidden", flexShrink: 0, background: C.lime, border: "2.5px solid rgba(255,255,255,0.9)", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, boxSizing: "border-box", cursor: onClick ? "pointer" : "default" }
    return onClick ? <button type="button" aria-label="Sua foto e conta" onClick={onClick} style={st}>{inner}</button> : <span style={st}>{inner}</span>
}


// ================== AJUSTAR FOTO (arrastar + zoom) ==================
function AjustarFoto({ file, titulo, onCancel, onConfirm }: { file: File; titulo?: string; onCancel: () => void; onConfirm: (b: Blob) => void }) {
    const P = 260
    const [url, setUrl] = React.useState("")
    const [nat, setNat] = React.useState<{ w: number; h: number } | null>(null)
    const [zoom, setZoom] = React.useState(1)
    const [off, setOff] = React.useState({ x: 0, y: 0 })
    const [erro, setErro] = React.useState("")
    const imgRef = React.useRef<HTMLImageElement | null>(null)
    const drag = React.useRef<null | { px: number; py: number; ox: number; oy: number }>(null)
    React.useEffect(() => {
        const u = URL.createObjectURL(file); setUrl(u)
        const im = new Image()
        im.onload = () => { imgRef.current = im; setNat({ w: im.naturalWidth, h: im.naturalHeight }) }
        im.onerror = () => setErro("Esse arquivo não parece ser uma foto. Tente outra.")
        im.src = u
        return () => URL.revokeObjectURL(u)
    }, [file])
    const base = nat ? P / Math.min(nat.w, nat.h) : 1
    const k = base * zoom
    const dw = nat ? nat.w * k : P, dh = nat ? nat.h * k : P
    const limita = (o: { x: number; y: number }, kk: number) => {
        if (!nat) return o
        const mx = Math.max(0, (nat.w * kk - P) / 2), my = Math.max(0, (nat.h * kk - P) / 2)
        return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) }
    }
    const mudarZoom = (z: number) => { const nz = Math.min(4, Math.max(1, z)); setZoom(nz); setOff((o) => limita(o, base * nz)) }
    const salvar = () => {
        const im = imgRef.current
        if (!im || !nat) return
        const S = 480
        const cv = document.createElement("canvas"); cv.width = S; cv.height = S
        const ctx = cv.getContext("2d")
        if (!ctx) { setErro("Não consegui ler essa foto."); return }
        const sw = P / k, sh = P / k
        const sx = nat.w / 2 - (P / 2 + off.x) / k
        const sy = nat.h / 2 - (P / 2 + off.y) / k
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, S, S)
        ctx.drawImage(im, sx, sy, sw, sh, 0, 0, S, S)
        cv.toBlob((b) => (b ? onConfirm(b) : setErro("Não consegui ler essa foto.")), "image/jpeg", 0.85)
    }
    return (
        <div role="dialog" aria-modal="true" aria-label="Ajustar foto" style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(10,30,20,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, boxSizing: "border-box" }}>
            <div style={{ ...card, width: "min(360px, 100%)", boxSizing: "border-box", padding: 22, gap: 14, alignItems: "center", fontFamily: BODY }}>
                <span style={{ fontSize: 18, fontWeight: 700, color: C.green, alignSelf: "flex-start" }}>{titulo || "Ajustar foto"}</span>
                <span style={{ fontSize: 13, color: C.muted, alignSelf: "flex-start", lineHeight: 1.5 }}>Arraste a foto para centralizar e use o zoom para aproximar.</span>
                {erro ? <Msg kind="erro">{erro}</Msg> : null}
                <div
                    onPointerDown={(e) => { if (!nat) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, ox: off.x, oy: off.y } }}
                    onPointerMove={(e) => { const d = drag.current; if (!d) return; setOff(limita({ x: d.ox + e.clientX - d.px, y: d.oy + e.clientY - d.py }, k)) }}
                    onPointerUp={() => { drag.current = null }}
                    onPointerCancel={() => { drag.current = null }}
                    onWheel={(e) => mudarZoom(zoom - e.deltaY * 0.002)}
                    style={{ position: "relative", width: P, height: P, borderRadius: 999, overflow: "hidden", background: C.cream, border: "3px solid " + C.lime, cursor: nat ? "grab" : "default", touchAction: "none", userSelect: "none", flexShrink: 0 }}
                >
                    {url && nat ? <img src={url} alt="" draggable={false} style={{ position: "absolute", left: P / 2 + off.x - dw / 2, top: P / 2 + off.y - dh / 2, width: dw, height: dh, maxWidth: "none", pointerEvents: "none" }} /> : <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, color: C.soft }}>Carregando…</span>}
                </div>
                <label style={{ ...lbl, width: "100%" }}>Zoom<input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => mudarZoom(Number(e.target.value))} style={{ width: "100%", accentColor: C.green }} /></label>
                <div style={{ display: "flex", gap: 8, width: "100%", justifyContent: "flex-end", flexWrap: "wrap" }}>
                    <button type="button" onClick={onCancel} style={btn("transparent", C.green, C.lime)}>Cancelar</button>
                    <button type="button" disabled={!nat} onClick={salvar} style={{ ...btn(C.orange, C.deep), opacity: nat ? 1 : 0.6 }}>Salvar foto</button>
                </div>
            </div>
        </div>
    )
}

function FotoPerfil({ uid, foto, nome, onChange }: { uid: string; foto: string; nome: string; onChange: (f: string) => void }) {
    const [busy, setBusy] = React.useState(false)
    const [msg, setMsg] = React.useState<null | { k: "ok" | "erro"; t: string }>(null)
    const inputRef = React.useRef<HTMLInputElement>(null)
    const [ajustando, setAjustando] = React.useState<File | null>(null)
    const caminho = SB + "/storage/v1/object/avatares/" + uid + "/foto.jpg"
    const reduzir = (file: File): Promise<Blob> => new Promise((res, rej) => {
        const url = URL.createObjectURL(file)
        const img = new Image()
        img.onload = () => {
            const lado = Math.min(img.naturalWidth, img.naturalHeight), S = 320
            const cv = document.createElement("canvas"); cv.width = S; cv.height = S
            const ctx = cv.getContext("2d")
            if (!ctx) { URL.revokeObjectURL(url); rej(new Error("Não consegui ler essa foto.")); return }
            ctx.drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, S, S)
            URL.revokeObjectURL(url)
            cv.toBlob((b) => (b ? res(b) : rej(new Error("Não consegui ler essa foto."))), "image/jpeg", 0.82)
        }
        img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Esse arquivo não parece ser uma foto. Tente outra.")) }
        img.src = url
    })
    const escolher = (file: File) => {
        setMsg(null)
        if (file.size > 25e6) { setMsg({ k: "erro", t: "Essa foto é grande demais. Escolha outra." }); return }
        setAjustando(file)
    }
    const enviar = async (blob: Blob) => {
        setAjustando(null); setMsg(null)
        setBusy(true)
        try {
            const s = await validSess()
            if (!s) throw new Error("Sua sessão expirou. Entre de novo.")
            const r = await fetch(caminho, { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + s.access_token, "Content-Type": "image/jpeg", "x-upsert": "true", "cache-control": "max-age=86400" }, body: blob })
            if (!r.ok) throw new Error("Não consegui enviar a foto. Tente de novo.")
            const pub = SB + "/storage/v1/object/public/avatares/" + uid + "/foto.jpg?v=" + Date.now()
            await db("POST", "rpc/definir_minha_foto", { p_url: pub })
            onChange(pub)
            setMsg({ k: "ok", t: "Foto atualizada!" })
        } catch (e: any) { setMsg({ k: "erro", t: e.message || "Não consegui enviar a foto." }) }
        setBusy(false)
    }
    const remover = async () => {
        if (!window.confirm("Remover sua foto?")) return
        setBusy(true); setMsg(null)
        try {
            const s = await validSess()
            if (s) await fetch(caminho, { method: "DELETE", headers: { apikey: KEY, Authorization: "Bearer " + s.access_token } })
            await db("POST", "rpc/definir_minha_foto", { p_url: "" })
            onChange("")
            setMsg({ k: "ok", t: "Foto removida." })
        } catch (e: any) { setMsg({ k: "erro", t: e.message || "Não consegui remover." }) }
        setBusy(false)
    }
    return (
        <section aria-label="Sua foto" style={card}>
            <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
                <Avatar foto={foto} nome={nome} size={88} />
                <div style={{ flex: "1 1 180px", minWidth: 0, ...stack(8) }}>
                    <span style={{ fontSize: 18, fontWeight: 700, color: C.green }}>Sua foto</span>
                    <span style={{ fontSize: 14, color: C.muted, lineHeight: 1.5 }}>Aparece no topo do app e para o adestrador.</span>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button type="button" disabled={busy} onClick={() => inputRef.current && inputRef.current.click()} style={{ ...btn(C.orange, C.deep), opacity: busy ? 0.6 : 1 }}>{busy ? "Enviando…" : foto ? "Trocar foto" : "Escolher foto"}</button>
                        {foto ? <button type="button" disabled={busy} onClick={remover} style={{ ...small, color: C.red }}>Remover</button> : null}
                    </div>
                </div>
            </div>
            <input ref={inputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const fl = e.target.files && e.target.files[0]; e.target.value = ""; if (fl) escolher(fl) }} />
            {msg ? <Msg kind={msg.k}>{msg.t}</Msg> : null}
            {ajustando ? <AjustarFoto file={ajustando} titulo="Ajustar sua foto" onCancel={() => setAjustando(null)} onConfirm={enviar} /> : null}
        </section>
    )
}

const primeiroNome = (n?: string) => (n || "").trim().split(" ")[0] || ""
const nomePadrao = (g: { nome?: string; sess: Sess | null }) => (g.sess ? g.sess.email : "")
const nomeExibicao = (g: { apelido?: string; nome?: string; sess: Sess | null }) => (g.apelido || "").trim() || nomePadrao(g)

function ApelidoEditor({ atual, padrao, onChange }: { atual: string; padrao: string; onChange: (a: string) => void }) {
    const [v, setV] = React.useState(atual)
    const [busy, setBusy] = React.useState(false)
    const [msg, setMsg] = React.useState<null | { k: "ok" | "erro"; t: string }>(null)
    React.useEffect(() => setV(atual), [atual])
    const salvar = async (novo: string) => {
        setBusy(true); setMsg(null)
        try {
            await db("POST", "rpc/definir_apelido", { p_apelido: novo })
            onChange(novo)
            setMsg({ k: "ok", t: novo ? "Pronto! Vamos te chamar de " + novo + "." : "Pronto! Voltamos a usar o padrão." })
        } catch (e: any) { setMsg({ k: "erro", t: e.message || "Não consegui salvar." }) }
        setBusy(false)
    }
    return (
        <form onSubmit={(e) => { e.preventDefault(); if (!busy) salvar(v.trim()) }} style={card}>
            <span style={{ fontSize: 18, fontWeight: 700, color: C.green }}>Como você gostaria de ser chamado(a)?</span>
            <label style={lbl}>Nome no app<input maxLength={40} autoComplete="nickname" value={v} onChange={(e) => setV(e.target.value)} placeholder="Ex.: Cris" style={field} /></label>
            {!atual ? <span style={{ fontSize: 13, color: C.soft, lineHeight: 1.5 }}>Sem preencher, usamos {padrao ? "“" + padrao + "”" : "o começo do seu e-mail"}.</span> : null}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="submit" disabled={busy || v.trim() === atual} style={{ ...btn(C.green, C.white), opacity: busy || v.trim() === atual ? 0.55 : 1 }}>Salvar</button>
                {atual ? <button type="button" disabled={busy} onClick={() => { setV(""); salvar("") }} style={{ ...small, color: C.red }}>Limpar</button> : null}
            </div>
            {msg ? <Msg kind={msg.k}>{msg.t}</Msg> : null}
        </form>
    )
}

function reduzirFoto(file: File): Promise<Blob> {
    return new Promise((res, rej) => {
        const url = URL.createObjectURL(file)
        const img = new Image()
        img.onload = () => {
            const lado = Math.min(img.naturalWidth, img.naturalHeight), S = 320
            const cv = document.createElement("canvas"); cv.width = S; cv.height = S
            const ctx = cv.getContext("2d")
            if (!ctx) { URL.revokeObjectURL(url); rej(new Error("Não consegui ler essa foto.")); return }
            ctx.drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, S, S)
            URL.revokeObjectURL(url)
            cv.toBlob((b) => (b ? res(b) : rej(new Error("Não consegui ler essa foto."))), "image/jpeg", 0.82)
        }
        img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Esse arquivo não parece ser uma foto. Tente outra.")) }
        img.src = url
    })
}
async function subirFoto(file: File, caminho: string): Promise<string> {
    if (file.size > 25e6) throw new Error("Essa foto é grande demais. Escolha outra.")
    const blob = await reduzirFoto(file)
    const s = await validSess()
    if (!s) throw new Error("Sua sessão expirou. Entre de novo.")
    const r = await fetch(SB + "/storage/v1/object/avatares/" + caminho, { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + s.access_token, "Content-Type": "image/jpeg", "x-upsert": "true", "cache-control": "max-age=86400" }, body: blob })
    if (!r.ok) throw new Error("Não consegui enviar a foto. Tente de novo.")
    return SB + "/storage/v1/object/public/avatares/" + caminho + "?v=" + Date.now()
}
async function subirBlob(blob: Blob, caminho: string): Promise<string> {
    const s = await validSess()
    if (!s) throw new Error("Sua sessão expirou. Entre de novo.")
    const r = await fetch(SB + "/storage/v1/object/avatares/" + caminho, { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + s.access_token, "Content-Type": "image/jpeg", "x-upsert": "true", "cache-control": "max-age=86400" }, body: blob })
    if (!r.ok) throw new Error("Não consegui enviar a foto. Tente de novo.")
    return SB + "/storage/v1/object/public/avatares/" + caminho + "?v=" + Date.now()
}
async function apagarFoto(caminho: string) {
    const s = await validSess()
    if (s) await fetch(SB + "/storage/v1/object/avatares/" + caminho, { method: "DELETE", headers: { apikey: KEY, Authorization: "Bearer " + s.access_token } })
}

function CaoFoto({ cao, uid, size = 96, editavel, onChange }: { cao: { id: string; nome: string; foto_url?: string }; uid: string; size?: number; editavel?: boolean; onChange?: (url: string) => void }) {
    const [busy, setBusy] = React.useState(false)
    const [erro, setErro] = React.useState("")
    const ref = React.useRef<HTMLInputElement>(null)
    const [ajustando, setAjustando] = React.useState<File | null>(null)
    const caminho = uid + "/caes/" + cao.id + ".jpg"
    const escolher = (file: File) => {
        setErro("")
        if (file.size > 25e6) { setErro("Essa foto é grande demais. Escolha outra."); return }
        setAjustando(file)
    }
    const enviarCao = async (blob: Blob) => {
        setAjustando(null); setErro(""); setBusy(true)
        try { const url = await subirBlob(blob, caminho); await db("PATCH", "caes?id=eq." + cao.id, { foto_url: url }); if (onChange) onChange(url) } catch (e: any) { setErro(e.message || "Não consegui enviar a foto.") }
        setBusy(false)
    }
    const remover = async () => {
        if (!window.confirm("Remover a foto de " + cao.nome + "?")) return
        setErro(""); setBusy(true)
        try { await apagarFoto(caminho); await db("PATCH", "caes?id=eq." + cao.id, { foto_url: "" }); if (onChange) onChange("") } catch (e: any) { setErro(e.message || "Não consegui remover.") }
        setBusy(false)
    }
    const circulo = (
        <>
            <span style={{ position: "absolute", inset: 0, borderRadius: 999, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", background: C.cream }}>
                {cao.foto_url ? <img src={cao.foto_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : <span style={{ color: C.green, display: "flex" }}><Icone nome="pata" size={Math.round(size * 0.46)} /></span>}
            </span>
            {editavel ? <span aria-hidden="true" style={{ position: "absolute", right: -2, bottom: -2, width: 32, height: 32, borderRadius: 999, background: C.orange, color: C.deep, display: "flex", alignItems: "center", justifyContent: "center", border: "2.5px solid " + C.white }}><Icone nome="camera" size={16} /></span> : null}
            {busy ? <span style={{ position: "absolute", inset: 0, borderRadius: 999, background: "rgba(255,255,255,0.75)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: C.green }}>Enviando…</span> : null}
        </>
    )
    const base: React.CSSProperties = { position: "relative", width: size, height: size, borderRadius: 999, padding: 0, border: "3px solid " + C.lime, background: C.cream, flexShrink: 0, boxSizing: "border-box", display: "block" }
    if (!editavel) return <span aria-hidden="true" style={base}>{circulo}</span>
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <button type="button" disabled={busy} aria-label={(cao.foto_url ? "Trocar a foto de " : "Colocar uma foto de ") + cao.nome} onClick={() => ref.current && ref.current.click()} style={{ ...base, cursor: "pointer" }}>{circulo}</button>
            <div style={{ flex: "1 1 160px", minWidth: 0, ...stack(6) }}>
                <span style={{ fontSize: 14, color: C.muted, lineHeight: 1.5 }}>{cao.foto_url ? "Toque na foto para trocar." : "Toque no círculo para colocar uma foto de " + cao.nome + "."}</span>
                {cao.foto_url ? <button type="button" disabled={busy} onClick={remover} style={{ ...small, color: C.red, alignSelf: "flex-start" }}>Remover foto</button> : null}
            </div>
            <input ref={ref} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const fl = e.target.files && e.target.files[0]; e.target.value = ""; if (fl) escolher(fl) }} />
            {erro ? <div style={{ width: "100%" }}><Msg kind="erro">{erro}</Msg></div> : null}
            {ajustando ? <AjustarFoto file={ajustando} titulo={"Ajustar a foto de " + cao.nome} onCancel={() => setAjustando(null)} onConfirm={enviarCao} /> : null}
        </div>
    )
}

type SuporteCfg = { whatsapp: string; horario: string }
const soDigitos = (t: string) => t.split("").filter((ch) => ch >= "0" && ch <= "9").join("")
function Suporte({ staff, nome, cao }: { staff: boolean; nome: string; cao: string }) {
    const [cfg, setCfg] = React.useState<SuporteCfg>({ whatsapp: "", horario: "" })
    const [carregado, setCarregado] = React.useState(false)
    const [form, setForm] = React.useState<SuporteCfg | null>(null)
    const [msg, setMsg] = React.useState<null | { k: "ok" | "erro"; t: string }>(null)
    const [busy, setBusy] = React.useState(false)
    const carregar = React.useCallback(async () => {
        try { const r = await db("GET", "suporte?select=whatsapp,horario&id=eq.1"); setCfg(r && r[0] ? r[0] : { whatsapp: "", horario: "" }) } catch (e) {}
        setCarregado(true)
    }, [])
    React.useEffect(() => { carregar() }, [carregar])
    const numero = soDigitos(cfg.whatsapp)
    const texto = "Oi! Aqui é " + (nome || "um(a) aluno(a) da Faunáticos") + (cao ? ", tutor(a) do " + cao : "") + ". Preciso de ajuda com: "
    const wa = numero ? "https://wa.me/" + (numero.length <= 11 ? "55" + numero : numero) + "?text=" + enc(texto) : ""
    const gravar = async (dados: SuporteCfg, ok: string) => {
        setBusy(true); setMsg(null)
        try { await db("POST", "suporte", { id: 1, whatsapp: dados.whatsapp, horario: dados.horario, atualizado_em: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal"); setForm(null); await carregar(); setMsg({ k: "ok", t: ok }) } catch (e: any) { setMsg({ k: "erro", t: e.message || "Não consegui salvar." }) }
        setBusy(false)
    }
    const salvar = () => {
        if (!form) return
        const dig = soDigitos(form.whatsapp)
        if (dig && (dig.length < 10 || dig.length > 13)) { setMsg({ k: "erro", t: "Confira o número: DDD + número, ex.: 27 99999-9999." }); return }
        gravar({ whatsapp: dig, horario: form.horario.trim() }, "Suporte atualizado.")
    }
    const faq: [string, string][] = [
        ["Esqueci minha senha", "Fale com o adestrador: ele gera uma senha nova para você entrar e criar outra."],
        ["Como troco minha foto, nome ou senha?", "Menu → Minha conta."],
        ["Como coloco a foto do meu cão?", "Menu → Gerenciar cães → toque no círculo do cão."],
        ["Onde registro o treino?", "Na aba Treino: escolha o exercício, use o cronômetro e salve o treino."],
        ["Onde vejo os encontros e lives?", "Na aba Eventos. Dá para adicionar cada um na sua agenda."],
    ]
    if (!carregado) return <Loading />
    return (
        <>
            <section aria-label="Fale com o adestrador" style={card}>
                <div style={kicker}>Precisa de ajuda?</div>
                <span style={{ fontSize: 20, fontWeight: 700, color: C.green }}>Fale com o adestrador</span>
                {wa ? (
                    <>
                        <p style={{ margin: 0, fontSize: 15, color: C.muted, lineHeight: 1.6 }}>Tire dúvidas sobre os treinos, o app ou o seu cão. A conversa abre no WhatsApp com uma mensagem pronta.</p>
                        {cfg.horario ? <span style={{ fontSize: 14, color: C.ink }}>Horário de atendimento: <strong>{cfg.horario}</strong></span> : null}
                        <a href={wa} target="_blank" rel="noopener noreferrer" style={{ ...btn("#1E8A4C", C.white), textDecoration: "none", textAlign: "center", display: "block" }}>Chamar no WhatsApp</a>
                    </>
                ) : (
                    <p style={{ margin: 0, fontSize: 15, color: C.muted, lineHeight: 1.6 }}>{staff ? "Cadastre abaixo o WhatsApp de atendimento para os alunos verem o botão aqui." : "Em breve você poderá chamar o adestrador direto por aqui. Enquanto isso, use o contato que você já tem com ele."}</p>
                )}
            </section>
            {staff ? (
                <section aria-label="Configurar suporte" style={{ ...card, border: "2px solid " + C.orange }}>
                    <span style={{ fontWeight: 700, color: C.green }}>Configurar suporte · só a equipe vê</span>
                    {form ? (
                        <form onSubmit={(e) => { e.preventDefault(); if (!busy) salvar() }} style={stack(12)}>
                            <label style={lbl}>WhatsApp de atendimento<input type="tel" inputMode="tel" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} placeholder="27 99999-9999" style={field} /></label>
                            <label style={lbl}>Horário de atendimento (opcional)<input value={form.horario} onChange={(e) => setForm({ ...form, horario: e.target.value })} placeholder="Seg a sex, das 9h às 18h" style={field} /></label>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="submit" disabled={busy} style={btn(C.green, C.white)}>Salvar</button><button type="button" onClick={() => setForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button></div>
                        </form>
                    ) : (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                            <span style={{ fontSize: 14, color: C.muted }}>{numero ? "Número atual: " + numero + (cfg.horario ? " · " + cfg.horario : "") : "Nenhum número cadastrado."}</span>
                            <button type="button" onClick={() => setForm({ whatsapp: cfg.whatsapp, horario: cfg.horario })} style={small}>{numero ? "Editar" : "+ Cadastrar número"}</button>
                            {numero ? <button type="button" disabled={busy} onClick={() => { if (window.confirm("Apagar o número de suporte? Os alunos deixam de ver o botão do WhatsApp.")) gravar({ whatsapp: "", horario: "" }, "Número apagado.") }} style={{ ...small, color: C.red }}>Apagar</button> : null}
                        </div>
                    )}
                    {msg ? <Msg kind={msg.k}>{msg.t}</Msg> : null}
                </section>
            ) : null}
            <section aria-label="Dúvidas frequentes" style={card}>
                <div style={kicker}>Dúvidas frequentes</div>
                <div>
                    {faq.map(([p, r]) => (
                        <details key={p} style={{ borderTop: "1.5px solid " + C.line, padding: "14px 0" }}>
                            <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 15, color: C.ink }}>{p}</summary>
                            <p style={{ margin: "8px 0 0", fontSize: 14, color: C.muted, lineHeight: 1.6 }}>{r}</p>
                        </details>
                    ))}
                </div>
            </section>
        </>
    )
}

let suporteCache: string | null = null
function useSuporteNumero() {
    const [n, setN] = React.useState(suporteCache || "")
    React.useEffect(() => {
        if (suporteCache !== null) { setN(suporteCache); return }
        db("GET", "suporte?select=whatsapp&id=eq.1").then((r: any) => { suporteCache = r && r[0] ? soDigitos(r[0].whatsapp || "") : ""; setN(suporteCache) }).catch(() => {})
    }, [])
    return n
}
function AjudaExercicio({ nome, cao, exercicio, lateral }: { nome: string; cao: string; exercicio: string; lateral?: boolean }) {
    const numero = useSuporteNumero()
    if (!numero) return null
    const texto = "Oi! Aqui é " + (nome || "um(a) aluno(a) da Faunáticos") + (cao ? ", tutor(a) do " + cao : "") + ". Travei no exercício" + (exercicio ? " “" + exercicio + "”" : "") + " e preciso de ajuda."
    const wa = "https://wa.me/" + (numero.length <= 11 ? "55" + numero : numero) + "?text=" + enc(texto)
    return (
        <aside aria-label="Ajuda com exercício" style={{ background: C.green, color: C.white, borderRadius: lateral ? 18 : 22, padding: lateral ? 16 : 22, display: "flex", flexDirection: "column", gap: 10, boxSizing: "border-box" }}>
            <span style={{ display: "flex", color: C.lime }}><Icone nome="suporte" size={lateral ? 26 : 30} /></span>
            <span style={{ fontWeight: 700, fontSize: lateral ? 16 : 18, lineHeight: 1.3 }}>Travou no treino?</span>
            <span style={{ fontSize: 14, opacity: 0.9, lineHeight: 1.5 }}>Mande uma mensagem para o adestrador que ele te ajuda.</span>
            <a href={wa} target="_blank" rel="noopener noreferrer" style={{ ...btn(C.orange, C.deep), textDecoration: "none", textAlign: "center", display: "block", fontSize: 14, padding: "10px 14px" }}>Pedir ajuda no WhatsApp</a>
        </aside>
    )
}

type ItemMenu = { icon: string; label: string; desc?: string; onClick?: () => void; href?: string; perigo?: boolean }
function MenuLista({ itens }: { itens: ItemMenu[] }) {
    return (
        <nav aria-label="Mais opções" style={{ background: C.white, borderRadius: 22, border: "2px solid " + C.line, overflow: "hidden" }}>
            {itens.map((it, i) => {
                const inner = (
                    <>
                        <span style={{ color: it.perigo ? C.red : C.green, display: "flex", flexShrink: 0 }}><Icone nome={it.icon} size={26} /></span>
                        <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                            <span style={{ display: "block", fontSize: 17, fontWeight: 500, color: it.perigo ? C.red : C.ink }}>{it.label}</span>
                            {it.desc ? <span style={{ display: "block", fontSize: 13, color: C.soft, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.desc}</span> : null}
                        </span>
                        {!it.perigo ? <span style={{ color: C.ink, display: "flex", flexShrink: 0 }}><Icone nome="chevron" size={22} /></span> : null}
                    </>
                )
                const st: React.CSSProperties = { display: "flex", alignItems: "center", gap: 18, width: "100%", minHeight: 68, padding: "16px 20px", background: "none", border: "none", borderTop: i ? "1.5px solid " + C.line : "none", cursor: "pointer", fontFamily: BODY, textDecoration: "none", boxSizing: "border-box" }
                return it.href ? <a key={it.label} href={it.href} style={st}>{inner}</a> : <button key={it.label} type="button" onClick={it.onClick} style={st}>{inner}</button>
            })}
        </nav>
    )
}
function VoltarMenu({ onClick }: { onClick: () => void }) {
    return <button type="button" onClick={onClick} style={{ ...small, alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6 }}><Icone nome="voltar" size={18} />Voltar ao menu</button>
}
type Evento = { id: string; titulo: string; descricao: string; inicio: string; local: string; link: string; ativo: boolean; formato?: string; duracao_min?: number; google_id?: string; meet_auto?: boolean; convites_enviados?: boolean }
type AgendaCfg = { url: string; segredo: string; conta: string }
async function chamarAgenda(cfg: AgendaCfg, dados: any): Promise<any> {
    let r: Response
    try { r = await fetch(cfg.url, { method: "POST", body: JSON.stringify({ ...dados, segredo: cfg.segredo }) }) } catch (e) { throw new Error("Não consegui falar com o Google. Confira o endereço da integração.") }
    const txt = await r.text()
    let j: any = null
    try { j = JSON.parse(txt) } catch (e) { throw new Error("O Google não respondeu como esperado. Confira o endereço da integração.") }
    if (!j || !j.ok) throw new Error((j && j.erro) || "Falha na integração com o Google.")
    return j
}
const fimEv = (e: Evento) => new Date(new Date(e.inicio).getTime() + (e.duracao_min || 60) * 60000)
const durTxt = (m: number) => (m >= 60 ? Math.floor(m / 60) + "h" + (m % 60 ? pad2(m % 60) : "") : m + " min")
const zCal = (d: Date) => d.toISOString().split(".")[0].split("-").join("").split(":").join("") + "Z"
const textoAgenda = (e: Evento) => (e.descricao ? e.descricao + "\n\n" : "") + (e.link ? (e.formato === "online" ? "Entrar no Google Meet: " : "Link: ") + e.link + "\n\n" : "") + "Faunáticos · área do aluno"
const localAgenda = (e: Evento) => (e.formato === "online" ? e.link || "Online" : e.local)
const googleAgendaUrl = (e: Evento) => "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + enc(e.titulo) + "&dates=" + zCal(new Date(e.inicio)) + "/" + zCal(fimEv(e)) + "&details=" + enc(textoAgenda(e)) + "&location=" + enc(localAgenda(e))
function baixarIcs(e: Evento) {
    const esc = (t: string) => t.split("\\").join("\\\\").split(";").join("\\;").split(",").join("\\,").split("\n").join("\\n")
    const linhas = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Faunaticos//Area do aluno//PT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
        "BEGIN:VEVENT", "UID:" + e.id + "@faunaticos", "DTSTAMP:" + zCal(new Date()), "DTSTART:" + zCal(new Date(e.inicio)), "DTEND:" + zCal(fimEv(e)),
        "SUMMARY:" + esc(e.titulo), "DESCRIPTION:" + esc(textoAgenda(e)), "LOCATION:" + esc(localAgenda(e)),
    ]
    if (e.link) linhas.push("URL:" + e.link)
    linhas.push("BEGIN:VALARM", "TRIGGER:-PT30M", "ACTION:DISPLAY", "DESCRIPTION:" + esc(e.titulo), "END:VALARM", "END:VEVENT", "END:VCALENDAR")
    try {
        const blob = new Blob([linhas.join("\r\n")], { type: "text/calendar;charset=utf-8" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url; a.download = "faunaticos-evento.ics"
        document.body.appendChild(a); a.click(); a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (err) {}
}
const pad2 = (n: number) => (n < 10 ? "0" : "") + n
const fmtEv = (iso: string) => { try { return new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) } catch (e) { return iso } }

type BV = { titulo: string; mensagem: string; ebook_titulo: string; ebook_url: string; ativo: boolean }
const BTN_SOLTO: React.CSSProperties = { flexShrink: 0, height: "auto", minHeight: 52, whiteSpace: "normal", lineHeight: 1.3, padding: "14px 22px", width: "100%", boxSizing: "border-box" }
const BV_VAZIO: BV = { titulo: "", mensagem: "", ebook_titulo: "", ebook_url: "", ativo: true }

function BoasVindasModal({ bv, onClose }: { bv: BV; onClose: () => void }) {
    React.useEffect(() => {
        const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
        window.addEventListener("keydown", k)
        return () => window.removeEventListener("keydown", k)
    }, [onClose])
    return (
        <div role="dialog" aria-modal="true" aria-label={bv.titulo || "Boas-vindas"} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(10, 30, 15, 0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, boxSizing: "border-box" }}>
            <div style={{ width: "min(580px, 100%)", maxHeight: "90vh", overflowY: "auto", overflowX: "hidden", boxSizing: "border-box", background: C.cream, border: "3px solid " + C.orange, borderRadius: 24, padding: 28, fontFamily: BODY, color: C.ink, ...stack(16) }}>
                <div style={kicker}>Primeiro acesso</div>
                <h2 style={{ ...h2, fontSize: 36 }}>{bv.titulo || "Boas-vindas!"}</h2>
                <p style={{ margin: 0, fontSize: 16, lineHeight: 1.7, whiteSpace: "pre-line", flexShrink: 0 }}>{bv.mensagem}</p>
                {bv.ebook_url ? (
                    <a href={bv.ebook_url} target="_blank" rel="noopener noreferrer" style={{ ...btn(C.orange, C.deep), ...BTN_SOLTO, textDecoration: "none", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center" }}>Abrir o e-book{bv.ebook_titulo ? ": " + bv.ebook_titulo : ""}</a>
                ) : null}
                <button type="button" autoFocus onClick={onClose} style={{ ...btn(C.green, C.white), ...BTN_SOLTO }}>Começar minha trilha</button>
            </div>
        </div>
    )
}

function TelaArea() {
    const g = useGuard(false)
    const [aulas, setAulas] = React.useState<Aula[]>([])
    const [exs, setExs] = React.useState<Exe[]>([])
    const [caes, setCaes] = React.useState<Cao[]>([])
    const [prog, setProg] = React.useState<Prog[]>([])
    const [treinos, setTreinos] = React.useState<Treino[]>([])
    const [assist, setAssist] = React.useState<string[]>([])
    const [loaded, setLoaded] = React.useState(false)
    const [aulaId, setAulaId] = React.useState("")
    const [trilhas, setTrilhas] = React.useState<Trilha[] | null>(null)
    const [trilhaAberta, setTrilhaAberta] = React.useState("")
    const [arr, setArr] = React.useState<null | { ctx: string; from: number; over: number }>(null)
    const [trilhaForm, setTrilhaForm] = React.useState<null | { id: string | null; titulo: string; descricao: string }>(null)
    const [caoId, setCaoId] = React.useState("")
    const [exAberto, setExAberto] = React.useState("")
    const [manualAberto, setManualAberto] = React.useState(false)
    const [exId, setExId] = React.useState("")
    const [admin, setAdmin] = React.useState(false)
    const [toast, setToast] = React.useState("")
    const [erro, setErro] = React.useState("")
    const [aulaForm, setAulaForm] = React.useState<null | { id: string | null; titulo: string; descricao: string; url: string; trilha?: string }>(null)
    const [exForm, setExForm] = React.useState<null | { id: string | null; titulo: string; instrucoes: string; minutos: string; video: string; trilha?: string }>(null)
    const [treinoTrilha, setTreinoTrilha] = React.useState("")
    const [caoForm, setCaoForm] = React.useState<null | { id: string | null; nome: string }>(null)
    const [running, setRunning] = React.useState(false)
    const [elapsed, setElapsed] = React.useState(0)
    const [manualMin, setManualMin] = React.useState("")
    const [nota, setNota] = React.useState("")
    const [busy, setBusy] = React.useState(false)
    const [bv, setBv] = React.useState<BV | null>(null)
    const [bvOpen, setBvOpen] = React.useState(false)
    const [bvForm, setBvForm] = React.useState<BV | null>(null)
    const bvChecked = React.useRef(false)
    const bvMarcado = React.useRef(false)
    const [tab, setTab] = React.useState("inicio")
    const wideA = useWide()
    const [eventos, setEventos] = React.useState<Evento[]>([])
    const [evForm, setEvForm] = React.useState<null | { id: string | null; titulo: string; descricao: string; data: string; hora: string; local: string; link: string; ativo: boolean; formato: string; duracao: string; convidar: boolean }>(null)
    const [agCfg, setAgCfg] = React.useState<AgendaCfg | null>(null)
    const [agForm, setAgForm] = React.useState<null | { url: string; segredo: string }>(null)
    const [agora, setAgora] = React.useState(Date.now())
    React.useEffect(() => { const t = window.setInterval(() => setAgora(Date.now()), 30000); return () => window.clearInterval(t) }, [])
    const [verPassados, setVerPassados] = React.useState(false)

    const uid = g.sess ? g.sess.uid : ""
    const staff = g.papel === "adm" || g.papel === "adestrador"

    const loadAll = React.useCallback(async () => {
        if (!uid) return
        try {
            const [a, e, c, as] = await Promise.all([
                db("GET", "aulas?select=*&order=ordem.asc,criado_em.asc"),
                db("GET", "exercicios?select=*&order=ordem.asc,criado_em.asc"),
                db("GET", "caes?select=id,nome,dono,foto_url&dono=eq." + uid + "&order=criado_em.asc"),
                db("GET", "aulas_assistidas?select=aula_id&user_id=eq." + uid),
            ])
            try { const tr = await db("GET", "trilhas?select=*&order=ordem.asc,criado_em.asc"); setTrilhas(tr || []) } catch (er) { setTrilhas(null) }
            setAulas(a || []); setExs(e || []); setCaes(c || []); setAssist((as || []).map((x: any) => x.aula_id))
            try {
                const [b, me] = await Promise.all([db("GET", "boas_vindas?select=*&id=eq.1"), meuAcesso()])
                const row: BV | null = b && b[0] ? b[0] : null
                setBv(row)
                if (!bvChecked.current) { bvChecked.current = true; if (row && row.ativo && me && !(me as any).boas_vindas_vista) setBvOpen(true) }
            } catch (e) {}
            try { const ev = await db("GET", "eventos?select=*&order=inicio.asc"); setEventos(ev || []) } catch (e) {}
            try { const ag = await db("GET", "integracao_agenda?select=url,segredo,conta&id=eq.1"); setAgCfg(ag && ag[0] && ag[0].url ? ag[0] : null) } catch (e) { setAgCfg(null) }
            const ids = (c || []).map((x: Cao) => x.id)
            if (ids.length) {
                const inList = "in.(" + ids.join(",") + ")"
                const [p, t] = await Promise.all([db("GET", "progresso?select=*&cao_id=" + inList), db("GET", "treinos?select=*&cao_id=" + inList + "&order=data.desc")])
                setProg(p || []); setTreinos(t || [])
            } else { setProg([]); setTreinos([]) }
            setErro("")
        } catch (err: any) { if (err.message === "SEM_SESSAO") go("/entrar"); else setErro(err.message) }
        setLoaded(true)
    }, [uid])

    React.useEffect(() => { if (g.ready && g.papel) loadAll() }, [g.ready, g.papel, loadAll])
    React.useEffect(() => { if (g.ready && staff && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("editar") !== null) { setAdmin(true); setTab(new URLSearchParams(window.location.search).get("aba") || "aulas") } }, [g.ready, staff])
    React.useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(""), 3200); return () => window.clearTimeout(t) }, [toast])

    const aula = aulas.find((x) => x.id === aulaId) || aulas[0]
    const cao = caes.find((x) => x.id === caoId) || caes[0]
    const ex = exs.find((x) => x.id === exId) || exs[0]
    const isDone = (cId: string, eId: string) => prog.some((p) => p.cao_id === cId && p.exercicio_id === eId && p.concluido)
    const tCao = cao ? treinos.filter((t) => t.cao_id === cao.id) : []
    const tEx = ex ? tCao.filter((t) => t.exercicio_id === ex.id) : []
    const doneCount = cao ? exs.filter((e) => isDone(cao.id, e.id)).length : 0
    const assistidasN0 = assist.filter((a) => aulas.some((x) => x.id === a)).length
    const totalTime = tCao.reduce((a, t) => a + t.segundos, 0)
    // ---- gamificação (regras provisórias) ----
    const PTS = { aula: 10, treino: 5, fase: 30, treinosPorDia: 3 }
    const NIVEIS = [{ nome: "Filhote", min: 0 }, { nome: "Aprendiz", min: 100 }, { nome: "Parceiro", min: 300 }, { nome: "Faunático", min: 600 }]
    const pontos = (() => {
        if (!cao) return 0
        const porDia: Record<string, number> = {}
        tCao.forEach((t) => { const d = String(t.data || "").slice(0, 10); porDia[d] = (porDia[d] || 0) + 1 })
        const treinosValidos = Object.keys(porDia).reduce((a, d) => a + Math.min(porDia[d], PTS.treinosPorDia), 0)
        return assistidasN0 * PTS.aula + treinosValidos * PTS.treino + doneCount * PTS.fase
    })()
    const nivelIdx = NIVEIS.reduce((a, n, i) => (pontos >= n.min ? i : a), 0)
    const nivel = NIVEIS[nivelIdx], proxNivel = NIVEIS[nivelIdx + 1]
    const pctNivel = proxNivel ? Math.round(((pontos - nivel.min) / (proxNivel.min - nivel.min)) * 100) : 100
    const target = ex ? ex.minutos * 60 : 0

    React.useEffect(() => { if (!running) return; const t = window.setInterval(() => setElapsed((v) => v + 1), 1000); return () => window.clearInterval(t) }, [running])
    React.useEffect(() => { setRunning(false); setElapsed(0) }, [(cao ? cao.id : "") + "|" + (ex ? ex.id : "")])
    React.useEffect(() => { if (running && target && elapsed >= target) { setRunning(false); setToast("Meta de " + fmtDur(target) + " atingida! Registre o treino.") } }, [elapsed, running, target])

    const act = async (fn: () => Promise<any>, okMsg?: string | (() => string)) => {
        setBusy(true)
        try { await fn(); await loadAll(); const m = typeof okMsg === "function" ? okMsg() : okMsg; if (m) setToast(m) } catch (err: any) { setToast(err.message) }
        setBusy(false)
    }

    const saveAula = () => {
        if (!aulaForm) return
        if (aulaForm.url.trim() && !ytId(aulaForm.url)) { setToast("Não reconheci essa URL do YouTube."); return }
        const body = { titulo: aulaForm.titulo.trim() || "Nova aula", descricao: aulaForm.descricao, youtube_url: aulaForm.url.trim(), ...(trilhas ? { trilha_id: aulaForm.trilha || null } : {}) }
        const f = aulaForm
        act(async () => {
            if (f.id) await db("PATCH", "aulas?id=eq." + f.id, body)
            else { const r = await db("POST", "aulas", { ...body, ordem: Math.max.apply(null, [0].concat(aulas.map((a) => a.ordem || 0), (trilhas || []).map((t) => t.ordem || 0))) + 1 }, "return=representation"); if (r && r[0]) setAulaId(r[0].id) }
            setAulaForm(null)
        }, "Aula salva.")
    }
    const saveTrilha = () => {
        if (!trilhaForm) return
        const f = trilhaForm
        const body = { titulo: f.titulo.trim() || "Nova trilha", descricao: f.descricao }
        act(async () => {
            if (f.id) await db("PATCH", "trilhas?id=eq." + f.id, body)
            else { const r = await db("POST", "trilhas", { ...body, ordem: Math.max.apply(null, [0].concat(aulas.map((a) => a.ordem || 0), (trilhas || []).map((t) => t.ordem || 0))) + 1 }, "return=representation"); if (r && r[0]) setTrilhaAberta(r[0].id) }
            setTrilhaForm(null)
        }, "Trilha salva.")
    }
    const delTrilha = (id: string) => { if (window.confirm("Excluir esta trilha? As aulas dela não são apagadas: viram aulas avulsas.")) act(() => db("DELETE", "trilhas?id=eq." + id), "Trilha excluída.") }
    const delAula = (id: string) => { if (window.confirm("Excluir esta aula?")) act(() => db("DELETE", "aulas?id=eq." + id), "Aula excluída.") }
    const toggleAssist = (id: string) => act(() => assist.indexOf(id) >= 0 ? db("DELETE", "aulas_assistidas?user_id=eq." + uid + "&aula_id=eq." + id) : db("POST", "aulas_assistidas", { aula_id: id }))
    const saveEx = () => {
        if (!exForm) return
        if (exForm.video.trim() && !ytId(exForm.video)) { setToast("Não reconheci essa URL do YouTube."); return }
        const body = { titulo: exForm.titulo.trim() || "Novo exercício", instrucoes: exForm.instrucoes, minutos: Math.max(1, parseInt(exForm.minutos, 10) || 1), video_url: exForm.video.trim(), ...(trilhas ? { trilha_id: exForm.trilha || null } : {}) }
        const f = exForm
        act(async () => {
            if (f.id) await db("PATCH", "exercicios?id=eq." + f.id, body)
            else { const r = await db("POST", "exercicios", { ...body, ordem: exs.length ? Math.max.apply(null, exs.map((x) => x.ordem)) + 1 : 1 }, "return=representation"); if (r && r[0]) setExId(r[0].id) }
            setExForm(null)
        }, "Exercício salvo.")
    }
    const delEx = (id: string) => { if (window.confirm("Excluir este exercício e o histórico ligado a ele?")) act(() => db("DELETE", "exercicios?id=eq." + id), "Exercício excluído.") }
    const saveCao = () => {
        if (!caoForm) return
        const nome = caoForm.nome.trim(); if (!nome) return
        const f = caoForm
        act(async () => {
            if (f.id) await db("PATCH", "caes?id=eq." + f.id, { nome })
            else { const r = await db("POST", "caes", { nome }, "return=representation"); if (r && r[0]) setCaoId(r[0].id) }
            setCaoForm(null)
        }, f.id ? "Nome atualizado." : nome + " cadastrado! 🐾")
    }
    const delCao = (c: Cao) => { if (window.confirm("Remover " + c.nome + " e todo o histórico dele?")) act(() => db("DELETE", "caes?id=eq." + c.id), c.nome + " removido.") }
    const toggleDone = (eId: string) => { if (!cao) return; const d = isDone(cao.id, eId); act(() => db("POST", "progresso?on_conflict=cao_id,exercicio_id", { cao_id: cao.id, exercicio_id: eId, concluido: !d, atualizado_em: new Date().toISOString() }, "resolution=merge-duplicates"), d ? "Fase reaberta." : "Fase concluída! +100 pontos para " + cao.nome + " 🏆") }
    const registrar = (seg: number) => { if (!cao || !ex || seg <= 0) return; const n = nota.trim(); act(async () => { await db("POST", "treinos", { cao_id: cao.id, exercicio_id: ex.id, segundos: Math.round(seg), nota: n }); setRunning(false); setElapsed(0); setManualMin(""); setNota("") }, "Treino de " + fmtDur(seg) + " registrado para " + cao.nome + ".") }
    const delTreino = (id: string) => act(() => db("DELETE", "treinos?id=eq." + id), "Treino excluído.")

    const dataLocal = (d: Date) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate())
    const irAoFormEv = () => { if (typeof window === "undefined") return; window.setTimeout(() => { const el = document.getElementById("form-evento"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }) }, 60) }
    const novoEv = () => { irAoFormEv(); setEvForm({ id: null, titulo: "", descricao: "", data: dataLocal(new Date(Date.now() + 7 * 864e5)), hora: "19:00", local: "", link: "", ativo: true, formato: "online", duracao: "60", convidar: false }) }
    const editarEv = (e: Evento) => { const d = new Date(e.inicio); irAoFormEv(); setEvForm({ id: e.id, titulo: e.titulo, descricao: e.descricao, data: dataLocal(d), hora: pad2(d.getHours()) + ":" + pad2(d.getMinutes()), local: e.local, link: e.link, ativo: e.ativo, formato: e.formato || "presencial", duracao: String(e.duracao_min || 60), convidar: !!e.convites_enviados }) }
    const salvarEv = () => {
        if (!evForm) return
        if (!evForm.titulo.trim()) { setToast("Dê um nome ao evento."); return }
        const dt = new Date(evForm.data + "T" + (evForm.hora || "00:00"))
        if (isNaN(dt.getTime())) { setToast("Confira a data e a hora."); return }
        const link = evForm.link.trim()
        if (link && link.toLowerCase().indexOf("http") !== 0) { setToast("O link precisa começar com https://"); return }
        const online = evForm.formato === "online"
        const body = { titulo: evForm.titulo.trim(), descricao: evForm.descricao, inicio: dt.toISOString(), local: online ? "Online" : evForm.local.trim(), link, ativo: evForm.ativo, formato: online ? "online" : "presencial", duracao_min: Math.min(1440, Math.max(5, parseInt(evForm.duracao, 10) || 60)) }
        const fe = evForm
        const anterior = fe.id ? eventos.find((x) => x.id === fe.id) : undefined
        const cfg = agCfg
        let msgFinal = online && !link && !cfg ? "Evento salvo. Lembre de colar o link do Meet antes do encontro." : "Evento salvo."
        act(async () => {
            const linha: any = { ...body }
            if (cfg) {
                const autoMeet = online && (!link || (!!anterior && !!anterior.meet_auto && link === anterior.link))
                const convidar = fe.convidar && fe.ativo
                let convidados: string[] | undefined
                if (convidar) {
                    const em = await db("POST", "rpc/emails_alunos_ativos", {})
                    convidados = (em || []).map((x: any) => (typeof x === "string" ? x : x && x.emails_alunos_ativos)).filter(Boolean)
                }
                const linkTexto = autoMeet ? "" : link
                const desc = (body.descricao ? body.descricao + "\n\n" : "") + (linkTexto ? (online ? "Entrar no Google Meet: " : "Link: ") + linkTexto + "\n\n" : "") + "Faunáticos · área do aluno"
                try {
                    const r = await chamarAgenda(cfg, {
                        acao: anterior && anterior.google_id ? "atualizar" : "criar",
                        id: anterior ? anterior.google_id || "" : "",
                        titulo: body.titulo, descricao: desc,
                        local: online ? linkTexto : body.local,
                        inicio: body.inicio, fim: new Date(dt.getTime() + body.duracao_min * 60000).toISOString(),
                        online: autoMeet, convidar, convidados,
                    })
                    linha.google_id = r.id || ""
                    linha.meet_auto = autoMeet && !!r.meet
                    linha.convites_enviados = convidar || !!(anterior && anterior.convites_enviados)
                    if (autoMeet && r.meet) linha.link = r.meet
                    if (autoMeet && r.meet && !(anterior && anterior.meet_auto)) msgFinal = "Evento salvo com link do Meet criado."
                    if (convidar) msgFinal += " Convite enviado para " + (r.convidados || 0) + " aluno(s)."
                } catch (e: any) {
                    msgFinal = "Evento salvo, mas o Google Agenda não foi atualizado: " + (e.message || "erro")
                }
            }
            if (fe.id) await db("PATCH", "eventos?id=eq." + fe.id, linha); else await db("POST", "eventos", linha)
            setEvForm(null)
        }, () => msgFinal)
    }
    const excluirEv = (e: Evento) => {
        if (!window.confirm("Excluir o evento \"" + e.titulo + "\"?" + (e.convites_enviados && agCfg ? " Os alunos convidados vão receber o aviso de cancelamento." : ""))) return
        const cfg = agCfg
        act(async () => {
            if (cfg && e.google_id) { try { await chamarAgenda(cfg, { acao: "excluir", id: e.google_id }) } catch (er) {} }
            await db("DELETE", "eventos?id=eq." + e.id)
        }, "Evento excluído.")
    }
    const salvarAgenda = () => {
        if (!agForm) return
        const url = agForm.url.trim(), segredo = agForm.segredo.trim()
        if (url.indexOf("https://script.google.com/") !== 0) { setToast("Cole o endereço do app da Web (começa com https://script.google.com/)."); return }
        if (!segredo) { setToast("Cole a chave da integração."); return }
        let conta = ""
        act(async () => {
            const r = await chamarAgenda({ url, segredo, conta: "" }, { acao: "teste" })
            conta = r.conta || ""
            await db("POST", "integracao_agenda", { id: 1, url, segredo, conta, atualizado_em: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal")
            setAgForm(null)
        }, () => "Google Agenda conectado" + (conta ? " (" + conta + ")" : "") + "!")
    }
    const desligarAgenda = () => { if (window.confirm("Desconectar o Google Agenda? Os eventos já criados continuam na agenda, mas novos eventos voltam a pedir o link do Meet manualmente.")) act(() => db("DELETE", "integracao_agenda?id=eq.1"), "Google Agenda desconectado.") }
    const fecharBv = () => { setBvOpen(false); if (!bvMarcado.current) { bvMarcado.current = true; db("POST", "rpc/boas_vindas_ok", {}).catch(() => {}) } }
    const salvarBv = () => {
        if (!bvForm) return
        if (bvForm.ebook_url.trim() && bvForm.ebook_url.trim().toLowerCase().indexOf("http") !== 0) { setToast("O link do e-book precisa começar com https://"); return }
        const body = { id: 1, titulo: bvForm.titulo.trim(), mensagem: bvForm.mensagem, ebook_titulo: bvForm.ebook_titulo.trim(), ebook_url: bvForm.ebook_url.trim(), ativo: bvForm.ativo, atualizado_em: new Date().toISOString() }
        act(async () => { await db("POST", "boas_vindas", body, "resolution=merge-duplicates,return=minimal"); setBvForm(null) }, "Boas-vindas salvas.")
    }

    if (!g.ready) return <Loading />
    if (!g.papel) return <div style={{ ...card, fontFamily: BODY }}><Msg kind="erro">{g.erro || "Sem acesso."}</Msg><button type="button" onClick={() => { clearSess(); go("/entrar") }} style={btn(C.green, C.white)}>Voltar para o login</button></div>
    if (!loaded) return <Loading text="Carregando suas aulas…" />

    const vid = aula ? ytId(aula.youtube_url) : ""
    const R = 80, CIRC = 2 * Math.PI * R, ring = target ? Math.min(1, elapsed / target) : 0
    const tag = (on: boolean): React.CSSProperties => on ? { ...small, background: C.green, color: C.white, border: "1.5px solid " + C.green } : small

    const proxEx = cao ? exs.find((e) => !isDone(cao.id, e.id)) : undefined
    const assistidasN = assist.filter((a) => aulas.some((x) => x.id === a)).length
    const TIT_A: Record<string, string> = { inicio: "Sua trilha", aulas: "Aulas", eventos: "Eventos", treino: "Treino", comunidade: "Comunidade", menu: "Menu", caes: "Meus cães", conta: "Minha conta", instalar: "Tela inicial", suporte: "Suporte" }
    const SUB_MENU = ["conta", "caes", "instalar"]
    const evVis = eventos.filter((e) => e.ativo || admin)
    const futuros = evVis.filter((e) => fimEv(e).getTime() >= agora)
    const passados = evVis.filter((e) => fimEv(e).getTime() < agora).reverse()
    const cardEv = (e: Evento, passado?: boolean) => {
        const d = new Date(e.inicio), fim = fimEv(e)
        const online = e.formato === "online"
        const aoVivo = !passado && agora >= d.getTime() - 15 * 60000 && agora <= fim.getTime()
        const hoje = !aoVivo && !passado && new Date(agora).toDateString() === d.toDateString()
        const dias = Math.ceil((new Date(d.toDateString()).getTime() - new Date(new Date(agora).toDateString()).getTime()) / 864e5)
        const selo = (txt: string, bg: string, fg: string) => <span style={{ fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: bg, color: fg }}>{txt}</span>
        return (
            <article key={e.id} style={{ ...card, flexDirection: "row", alignItems: "flex-start", gap: 16, opacity: passado ? 0.7 : 1, border: "2px solid " + (aoVivo ? C.orange : e.ativo ? C.lime : C.red) }}>
                <div aria-hidden="true" style={{ flexShrink: 0, width: 60, borderRadius: 14, background: passado ? C.line : C.orange, color: C.deep, textAlign: "center", padding: "8px 0" }}>
                    <div style={{ fontFamily: DISPLAY, fontSize: 28, lineHeight: 1.05 }}>{pad2(d.getDate())}</div>
                    <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase" }}>{d.toLocaleString("pt-BR", { month: "short" }).split(".").join("")}</div>
                </div>
                <div style={{ flex: 1, minWidth: 0, ...stack(6) }}>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {aoVivo ? selo("● Acontecendo agora", C.orange, C.deep) : hoje ? selo("Hoje", C.green, C.white) : !passado && dias > 0 && dias <= 7 ? selo(dias === 1 ? "Amanhã" : "Em " + dias + " dias", C.cream, C.green) : null}
                        {selo(online ? "Online · Google Meet" : "Presencial", online ? C.blue : C.lime, online ? C.white : C.deep)}
                        {!e.ativo ? selo("Oculto para os alunos", C.red, C.white) : null}
                    </div>
                    <span style={{ fontSize: 18, fontWeight: 700, color: C.green }}>{e.titulo}</span>
                    <span style={{ fontSize: 14, color: C.muted }}>{fmtEv(e.inicio)} · {durTxt(e.duracao_min || 60)}{!online && e.local ? " · " + e.local : ""}</span>
                    {e.descricao ? <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-line" }}>{e.descricao}</p> : null}
                    {!passado && online && e.link ? (
                        <a href={e.link} target="_blank" rel="noopener noreferrer" style={{ ...btn(aoVivo ? C.orange : C.green, aoVivo ? C.deep : C.white), textDecoration: "none", textAlign: "center", display: "block", marginTop: 4 }}>{aoVivo ? "Entrar no Google Meet agora" : "Link do Google Meet"}</a>
                    ) : null}
                    {!passado && online && !e.link ? <span style={{ fontSize: 13, color: C.soft }}>O link da reunião aparece aqui antes do encontro.</span> : null}
                    {!passado && !online && e.link ? <a href={e.link} target="_blank" rel="noopener noreferrer" style={{ ...small, textDecoration: "none", display: "inline-flex", alignItems: "center", alignSelf: "flex-start" }}>Abrir link</a> : null}
                    {!passado ? (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 2 }}>
                            <span style={{ fontSize: 13, color: C.muted }}>Adicionar à agenda:</span>
                            <a href={googleAgendaUrl(e)} target="_blank" rel="noopener noreferrer" style={{ ...small, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>Google Agenda</a>
                            <button type="button" onClick={() => baixarIcs(e)} style={small}>iPhone / Outlook</button>
                        </div>
                    ) : null}
                    {admin ? (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
                            <button type="button" onClick={() => editarEv(e)} style={small}>Editar</button>
                            <button type="button" onClick={() => act(() => db("PATCH", "eventos?id=eq." + e.id, { ativo: !e.ativo }), e.ativo ? "Evento ocultado." : "Evento visível para os alunos.")} style={small}>{e.ativo ? "Ocultar" : "Mostrar"}</button>
                            <button type="button" onClick={() => excluirEv(e)} style={{ ...small, color: C.red }}>Excluir</button>
                        </div>
                    ) : null}
                </div>
            </article>
        )
    }

    return (
        <AppShell nome={nomeExibicao(g)} foto={g.foto || ""} titulo={TIT_A[tab] || "Faunáticos"} sub={cao ? (caes.length > 1 ? (
            <span style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", columnGap: 6, rowGap: 4, maxWidth: "100%" }}>Treinando com
            <label style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer", flexShrink: 0, maxWidth: "100%", background: "rgba(255,255,255,0.16)", border: "1px solid rgba(255,255,255,0.32)", borderRadius: 999, padding: "2px 8px 2px 10px" }}>
                <span style={{ fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 150 }}>{cao.nome}</span>
                <span aria-hidden="true" style={{ display: "flex", transform: "rotate(90deg)", flexShrink: 0 }}><Icone nome="chevron" size={12} /></span>
                <select aria-label="Trocar o cão do treino" value={cao.id} onChange={(e) => setCaoId(e.target.value)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", fontSize: 16 }}>
                    {caes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
            </label>
            </span>
        ) : "Treinando com " + cao.nome) : ""} tabs={TABS_ALUNO} tab={tab} ativa={SUB_MENU.indexOf(tab) >= 0 ? "menu" : tab} onTab={(t) => { setTab(t); setEvForm(null) }} onAvatar={() => setTab("conta")} onSuporte={() => setTab("suporte")} lateral={<AjudaExercicio lateral nome={nomeExibicao(g)} cao={cao ? cao.nome : ""} exercicio={ex ? ex.titulo : ""} />}>
            {bvOpen && bv ? <BoasVindasModal bv={bv} onClose={fecharBv} /> : null}
            {["menu", "conta", "instalar", "suporte"].indexOf(tab) < 0 ? (<>
            {erro ? <Msg kind="erro">{erro}</Msg> : null}
            {staff ? (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", background: admin ? C.blue : C.white, color: admin ? C.white : C.ink, border: "2px solid " + (admin ? C.blue : C.lime), borderRadius: 18, padding: "12px 16px" }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{admin ? "Modo edição ligado: as mudanças valem para todos os alunos." : "Você vê a área como o aluno vê."}</span>
                    <button type="button" aria-pressed={admin} onClick={() => { setAdmin((a) => !a); setAulaForm(null); setExForm(null) }} style={{ ...small, background: admin ? C.white : C.green, color: admin ? C.blue : C.white, border: "1.5px solid " + (admin ? C.white : C.green) }}>{admin ? "Sair do modo edição" : "Editar conteúdo"}</button>
                </div>
            ) : null}
            </>) : null}
            {tab === "inicio" ? (<>
            {(bv && bv.ativo) || admin ? (
                <section aria-label="Boas-vindas" style={{ ...card, border: "2px solid " + C.orange }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                        <div style={stack(6)}><div style={kicker}>Comece por aqui</div><h2 style={{ ...h2, fontSize: 28 }}>{bv ? (bv.ebook_titulo || "Material de boas-vindas") : "Boas-vindas (ainda não criadas)"}</h2></div>
                        {bv ? (
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                {bv.ebook_url ? <a href={bv.ebook_url} target="_blank" rel="noopener noreferrer" style={{ ...btn(C.orange, C.deep), textDecoration: "none", display: "inline-flex", alignItems: "center" }}>Abrir o e-book</a> : null}
                                <button type="button" onClick={() => setBvOpen(true)} style={small}>Ver mensagem de boas-vindas</button>
                            </div>
                        ) : null}
                    </div>
                    {bv && !bv.ativo ? <Msg kind="erro">Boas-vindas desativadas: os alunos não veem este bloco nem o pop-up.</Msg> : null}
                    {admin && !bvForm ? (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button type="button" onClick={() => setBvForm(bv ? { ...bv } : { ...BV_VAZIO })} style={small}>{bv ? "Editar boas-vindas" : "+ Criar boas-vindas"}</button>
                            {bv ? <button type="button" onClick={() => act(() => db("PATCH", "boas_vindas?id=eq.1", { ativo: !bv.ativo }), bv.ativo ? "Boas-vindas desativadas." : "Boas-vindas ativadas.")} style={small}>{bv.ativo ? "Desativar" : "Ativar"}</button> : null}
                            {bv ? <button type="button" onClick={() => { if (window.confirm("Mostrar o pop-up de boas-vindas de novo para todos os alunos no próximo acesso?")) act(() => db("POST", "rpc/resetar_boas_vindas", {}), "Pronto! Todos verão as boas-vindas de novo.") }} style={small}>Mostrar de novo para todos</button> : null}
                            {bv ? <button type="button" onClick={() => { if (window.confirm("Apagar a mensagem de boas-vindas e o link do e-book?")) act(() => db("DELETE", "boas_vindas?id=eq.1"), "Boas-vindas apagadas.") }} style={{ ...small, color: C.red }}>Apagar</button> : null}
                        </div>
                    ) : null}
                    {admin && bvForm ? (
                        <form onSubmit={(e) => { e.preventDefault(); salvarBv() }} style={stack(12)}>
                            <label style={lbl}>Título<input value={bvForm.titulo} onChange={(e) => setBvForm({ ...bvForm, titulo: e.target.value })} style={field} /></label>
                            <label style={lbl}>Mensagem<textarea rows={9} value={bvForm.mensagem} onChange={(e) => setBvForm({ ...bvForm, mensagem: e.target.value })} style={{ ...field, resize: "vertical", fontFamily: BODY, lineHeight: 1.6 }} /></label>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                                <label style={{ ...lbl, flex: "1 1 220px" }}>Nome do e-book<input value={bvForm.ebook_titulo} onChange={(e) => setBvForm({ ...bvForm, ebook_titulo: e.target.value })} style={field} /></label>
                                <label style={{ ...lbl, flex: "2 1 300px" }}>Link do e-book (Canva, Google Drive…)<input type="url" value={bvForm.ebook_url} onChange={(e) => setBvForm({ ...bvForm, ebook_url: e.target.value })} placeholder="https://" style={field} /></label>
                            </div>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="submit" disabled={busy} style={btn(C.green, C.white)}>Salvar boas-vindas</button><button type="button" onClick={() => setBvForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button></div>
                        </form>
                    ) : null}
                </section>
            ) : null}
            <section aria-label="Resumo" style={card}>
                {cao ? (<>
                    <div style={kicker}>Treinando com</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
                        <CaoFoto cao={cao} uid={uid} size={64} />
                        <span style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                            <span style={{ fontFamily: DISPLAY, fontSize: 32, lineHeight: 1.05, color: C.green, textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cao.nome}</span>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, alignSelf: "flex-start", background: C.cream, border: "1.5px solid " + C.lime, borderRadius: 999, padding: "3px 12px 3px 4px" }}>
                                <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 999, background: C.orange, color: C.deep, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13 }}>{nivelIdx + 1}</span>
                                <span style={{ fontSize: 14, fontWeight: 700, color: C.green, whiteSpace: "nowrap" }}>{nivel.nome} · {pontos} pts</span>
                            </span>
                        </span>
                    </div>
                    <div style={stack(6)}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13, color: C.muted }}><span style={{ fontWeight: 600 }}>Fases do treino</span><span>{doneCount} de {exs.length}{totalTime >= 60 ? " · " + fmtDur(totalTime) + " treinados" : ""}</span></div>
                        <div role="progressbar" aria-label="Fases concluídas" aria-valuemin={0} aria-valuemax={exs.length} aria-valuenow={doneCount} style={{ height: 10, borderRadius: 999, background: C.line, overflow: "hidden" }}><div style={{ width: (exs.length ? Math.round((doneCount / exs.length) * 100) : 0) + "%", height: "100%", background: C.orange, borderRadius: 999 }} /></div>
                    </div>
                    <div style={stack(6)}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13, color: C.muted }}><span style={{ fontWeight: 600 }}>Nível</span><span>{proxNivel ? "faltam " + (proxNivel.min - pontos) + " pts para " + proxNivel.nome : "nível máximo! 🏆"}</span></div>
                        <div role="progressbar" aria-label={"Progresso até o nível " + (proxNivel ? proxNivel.nome : nivel.nome)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pctNivel} style={{ height: 10, borderRadius: 999, background: C.line, overflow: "hidden" }}><div style={{ width: pctNivel + "%", height: "100%", background: C.green, borderRadius: 999 }} /></div>
                    </div>
                    <p style={{ margin: 0, fontSize: 15, color: C.ink, lineHeight: 1.6 }}>{proxEx ? <>Próximo exercício: <strong>{proxEx.titulo}</strong> · meta de {fmtDur(proxEx.minutos * 60)}</> : exs.length ? "Todas as fases concluídas! 🎉" : "Os exercícios aparecem aqui assim que o adestrador publicar."}</p>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button type="button" onClick={() => { if (proxEx) { setExId(proxEx.id); setExAberto(proxEx.id) } setTab("treino") }} style={btn(C.orange, C.deep)}>Ir para o treino</button>
                        <button type="button" onClick={() => setTab("aulas")} style={small}>Ver aulas ({assistidasN} de {aulas.length})</button>
                    </div>
                    <span style={{ fontSize: 12, color: C.soft, lineHeight: 1.5 }}>Ganhe pontos: aula assistida +{PTS.aula} · treino registrado +{PTS.treino} · fase concluída +{PTS.fase}</span>
                </>) : (<>
                    <div style={kicker}>Primeiro passo</div>
                    <span style={{ fontSize: 20, fontWeight: 700, color: C.green }}>Cadastre seu cão</span>
                    <p style={{ margin: 0, fontSize: 15, color: C.muted, lineHeight: 1.6 }}>Para acompanhar os treinos e a evolução, cadastre o cão (ou os cães) que você vai treinar.</p>
                    <button type="button" onClick={() => setTab("caes")} style={{ ...btn(C.orange, C.deep), alignSelf: "flex-start" }}>Cadastrar meu cão</button>
                </>)}
            </section>
            {futuros.length ? (
                <button type="button" onClick={() => setTab("eventos")} style={{ ...card, flexDirection: "row", alignItems: "center", gap: 14, cursor: "pointer", textAlign: "left", fontFamily: BODY, width: "100%", boxSizing: "border-box" }}>
                    <span style={{ color: C.orange, display: "flex", flexShrink: 0 }}><Icone nome="calendario" size={30} /></span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ ...kicker, display: "block" }}>Próximo evento</span>
                        <span style={{ display: "block", fontSize: 17, fontWeight: 700, color: C.green }}>{futuros[0].titulo}</span>
                        <span style={{ display: "block", fontSize: 14, color: C.muted }}>{fmtEv(futuros[0].inicio)}</span>
                    </span>
                    <span style={{ color: C.ink, display: "flex" }}><Icone nome="chevron" size={22} /></span>
                </button>
            ) : null}
            <InstalarApp dispensavel />
            </>) : null}
            {tab === "aulas" ? (() => {
                const validas = trilhas || []
                const soltas = aulas.filter((a) => !a.trilha_id || !validas.some((t) => t.id === a.trilha_id))
                type Item = { tipo: "trilha"; id: string; ordem: number; t: Trilha } | { tipo: "aula"; id: string; ordem: number; a: Aula }
                const topoAll: Item[] = [
                    ...validas.map((t) => ({ tipo: "trilha" as const, id: t.id, ordem: t.ordem || 0, t })),
                    ...soltas.map((a) => ({ tipo: "aula" as const, id: a.id, ordem: a.ordem || 0, a })),
                ].sort((x, y) => x.ordem - y.ordem)
                const aulasDe = (tid: string) => aulas.filter((a) => a.trilha_id === tid).sort((x, y) => (x.ordem || 0) - (y.ordem || 0))
                const topo = topoAll.filter((it) => admin || it.tipo === "aula" || aulasDe(it.id).length > 0)
                const soTrilhas = topo.filter((it) => it.tipo === "trilha")
                const aberta = trilhaAberta === "" ? (topo.length === 1 && soTrilhas.length === 1 ? soTrilhas[0].id : "") : trilhaAberta
                const rolar = (id: string) => window.setTimeout(() => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }) }, 80)
                const abrirTrilha = (id: string) => { const nova = aberta === id ? "-" : id; setTrilhaAberta(nova); setAulaId(""); if (nova !== "-") rolar("trilha-" + id) }
                const abrirAula = (id: string) => { const nova = aulaId === id ? "" : id; setAulaId(nova); setAulaForm(null); if (nova) rolar("aula-" + id) }
                const novaAula = (trilhaId: string) => { setAulaForm({ id: null, titulo: "", descricao: "", url: "", trilha: trilhaId }); rolar("form-aula") }
                const chev = (on: boolean) => <span aria-hidden="true" style={{ display: "flex", transform: on ? "rotate(90deg)" : "none", transition: "transform 0.2s", color: C.green, flexShrink: 0 }}><Icone nome="chevron" size={20} /></span>

                // ---- arrastar para reordenar (modo edição) ----
                const previa = <T,>(lista: T[], ctx: string): T[] => { if (!arr || arr.ctx !== ctx) return lista; const c = lista.slice(); const [m] = c.splice(arr.from, 1); c.splice(arr.over, 0, m); return c }
                const salvarOrdem = (novos: { tipo: string; id: string; ordem: number }[]) => act(async () => {
                    for (let i = 0; i < novos.length; i++) { const n = novos[i]; if ((n.ordem || 0) !== i + 1) await db("PATCH", (n.tipo === "trilha" ? "trilhas" : "aulas") + "?id=eq." + n.id, { ordem: i + 1 }) }
                }, "Ordem salva.")
                const iniciarArraste = (e: React.PointerEvent, ctx: string, from: number, lista: { tipo: string; id: string; ordem: number }[]) => {
                    e.preventDefault(); e.stopPropagation()
                    let over = from
                    setArr({ ctx, from, over })
                    const main = (e.currentTarget as HTMLElement).closest("main") as HTMLElement | null
                    const mover = (ev: PointerEvent) => {
                        const els = Array.from(document.querySelectorAll('[data-ctx="' + ctx + '"]')) as HTMLElement[]
                        let n = 0
                        els.forEach((el) => { if (el.getAttribute("data-arrastando") === "1") return; const r = el.getBoundingClientRect(); if (r.top + r.height / 2 < ev.clientY) n++ })
                        if (n !== over) { over = n; setArr({ ctx, from, over: n }) }
                        if (main) { const r = main.getBoundingClientRect(); if (ev.clientY < r.top + 60) main.scrollTop -= 10; else if (ev.clientY > r.bottom - 90) main.scrollTop += 10 }
                    }
                    const soltar = () => {
                        window.removeEventListener("pointermove", mover); window.removeEventListener("pointerup", soltar); window.removeEventListener("pointercancel", soltar)
                        setArr(null)
                        if (over !== from) { const c = lista.slice(); const [m] = c.splice(from, 1); c.splice(over, 0, m); salvarOrdem(c) }
                    }
                    window.addEventListener("pointermove", mover); window.addEventListener("pointerup", soltar); window.addEventListener("pointercancel", soltar)
                }
                const alca = (ctx: string, idx: number, lista: { tipo: string; id: string; ordem: number }[]) => admin ? (
                    <span role="button" tabIndex={-1} aria-label="Arrastar para mudar a ordem" title="Arrastar para mudar a ordem" onPointerDown={(e) => iniciarArraste(e, ctx, idx, lista)} style={{ touchAction: "none", cursor: "grab", display: "flex", alignItems: "center", justifyContent: "center", width: 28, alignSelf: "stretch", color: C.soft, flexShrink: 0 }}>
                        <svg width={14} height={20} viewBox="0 0 14 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="4" r="1.6" /><circle cx="10" cy="4" r="1.6" /><circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="4" cy="16" r="1.6" /><circle cx="10" cy="16" r="1.6" /></svg>
                    </span>
                ) : null

                const renderAula = (l: Aula, idx: number, ctx: string, lista: { tipo: string; id: string; ordem: number }[], numero: number | null, avulsa: boolean) => {
                    const ab = aulaId === l.id, w = assist.indexOf(l.id) >= 0, v = ytId(l.youtube_url)
                    const arrastando = !!arr && arr.ctx === ctx && lista[arr.from] && lista[arr.from].id === l.id
                    return (
                        <li key={l.id} id={"aula-" + l.id} data-ctx={ctx} data-arrastando={arrastando ? "1" : "0"} style={{ borderRadius: avulsa ? 24 : 16, background: ab ? C.cream : C.white, border: (avulsa ? "2px" : "1.5px") + " solid " + (arrastando ? C.orange : ab ? C.orange : avulsa ? C.lime : C.line), overflow: "hidden", scrollMarginTop: 12, opacity: arrastando ? 0.6 : 1, boxShadow: arrastando ? "0 6px 18px rgba(10,46,21,0.18)" : "none" }}>
                            <div style={{ display: "flex", alignItems: "stretch" }}>
                                {alca(ctx, idx, lista)}
                                <button type="button" aria-expanded={ab} onClick={() => abrirAula(l.id)} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, padding: avulsa ? 16 : 12, paddingLeft: admin ? 4 : avulsa ? 16 : 12, background: "none", border: 0, cursor: "pointer", textAlign: "left", fontFamily: BODY, color: C.ink }}>
                                    <span aria-hidden="true" style={{ width: 30, height: 30, flex: "0 0 30px", borderRadius: 999, background: w ? C.green : ab ? C.orange : C.lime, color: C.deep, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700 }}>{w ? <Check /> : numero !== null ? numero : <svg width={12} height={12} viewBox="0 0 24 24" fill={C.deep}><path d="M8 5v14l11-7z" /></svg>}</span>
                                    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                                        <span style={{ fontSize: avulsa ? 16 : 15, fontWeight: ab || avulsa ? 700 : 600, color: avulsa ? C.green : C.ink, lineHeight: 1.35 }}>{l.titulo}</span>
                                        <span style={{ fontSize: 12, color: C.soft }}>{avulsa ? "Aula avulsa · " : ""}{w ? "Assistida" : v ? "Vídeo" : "Vídeo em breve"}</span>
                                    </span>
                                    <span aria-hidden="true" style={{ display: "flex", transform: ab ? "rotate(-90deg)" : "rotate(90deg)", transition: "transform 0.2s", color: C.soft }}><Icone nome="chevron" size={18} /></span>
                                </button>
                            </div>
                            {ab ? (
                                <div style={{ padding: "0 12px 14px", ...stack(12) }}>
                                    <div style={{ position: "relative", width: "100%", paddingTop: "56.25%", borderRadius: 16, overflow: "hidden", background: C.deep }}>
                                        {v ? (
                                            <iframe key={v} title={l.titulo} src={"https://www.youtube-nocookie.com/embed/" + v + "?rel=0&modestbranding=1"} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} />
                                        ) : (
                                            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 24, textAlign: "center", color: C.cream }}>
                                                <div style={{ width: 60, height: 60, borderRadius: 999, background: C.orange, display: "flex", alignItems: "center", justifyContent: "center" }}><svg width={26} height={26} viewBox="0 0 24 24" fill={C.deep} aria-hidden="true"><path d="M8 5v14l11-7z" /></svg></div>
                                                <span style={{ fontWeight: 600 }}>Vídeo em breve</span>
                                            </div>
                                        )}
                                    </div>
                                    {l.descricao ? <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: C.muted, whiteSpace: "pre-line" }}>{l.descricao}</p> : null}
                                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                        <button type="button" onClick={() => toggleAssist(l.id)} style={tag(w)}>{w ? "✓ Assistida" : "Marcar como assistida"}</button>
                                        {admin ? <button type="button" onClick={() => { setAulaForm({ id: l.id, titulo: l.titulo, descricao: l.descricao, url: l.youtube_url, trilha: l.trilha_id || "" }); rolar("form-aula") }} style={small}>Editar aula / vídeo</button> : null}
                                        {admin ? <button type="button" onClick={() => delAula(l.id)} style={{ ...small, color: C.red }}>Excluir</button> : null}
                                    </div>
                                </div>
                            ) : null}
                        </li>
                    )
                }

                const topoVis = previa(topo, "topo")
                return (
            <section aria-label="Aulas" style={stack(16)}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 14, color: C.muted }}>{soTrilhas.length ? soTrilhas.length + " trilha" + (soTrilhas.length === 1 ? "" : "s") : ""}{soTrilhas.length && soltas.length ? " · " : ""}{soltas.length ? soltas.length + " aula" + (soltas.length === 1 ? "" : "s") + " avulsa" + (soltas.length === 1 ? "" : "s") : ""}</span>
                    <span style={{ fontSize: 14, color: C.muted }}>{assistidasN} de {aulas.length} aulas assistidas</span>
                </div>
                {admin && trilhas === null ? <Msg kind="info">As trilhas ainda não estão ativas no banco de dados. Enquanto isso, as aulas aparecem soltas.</Msg> : null}
                {admin && !trilhaForm && !aulaForm ? (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {trilhas !== null ? <button type="button" onClick={() => { setTrilhaForm({ id: null, titulo: "", descricao: "" }); rolar("form-trilha") }} style={{ ...small, borderStyle: "dashed", minHeight: 44, flex: "1 1 140px" }}>+ Nova trilha</button> : null}
                        <button type="button" onClick={() => novaAula("")} style={{ ...small, borderStyle: "dashed", minHeight: 44, flex: "1 1 140px" }}>+ Aula avulsa</button>
                    </div>
                ) : null}
                {admin && topo.length > 1 ? <span style={{ fontSize: 12, color: C.soft }}>Dica: segure os pontinhos ⠿ à esquerda e arraste para mudar a ordem.</span> : null}
                {trilhaForm ? (
                    <form id="form-trilha" onSubmit={(e) => { e.preventDefault(); saveTrilha() }} style={{ ...card, border: "2px solid " + C.orange, scrollMarginTop: 12 }}>
                        <span style={{ fontWeight: 700, color: C.green }}>{trilhaForm.id ? "Editar trilha" : "Nova trilha"}</span>
                        <label style={lbl}>Nome da trilha<input value={trilhaForm.titulo} onChange={(e) => setTrilhaForm({ ...trilhaForm, titulo: e.target.value })} placeholder="Ex.: Comando limitador" maxLength={80} style={field} /></label>
                        <label style={lbl}>Descrição (opcional)<textarea value={trilhaForm.descricao} onChange={(e) => setTrilhaForm({ ...trilhaForm, descricao: e.target.value })} rows={2} style={{ ...field, resize: "vertical" }} /></label>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button type="submit" disabled={busy} style={btn(C.green, C.white)}>Salvar trilha</button>
                            <button type="button" onClick={() => setTrilhaForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button>
                        </div>
                    </form>
                ) : null}
                {aulaForm ? (
                    <form id="form-aula" onSubmit={(e) => { e.preventDefault(); saveAula() }} style={{ ...card, border: "2px solid " + C.orange, scrollMarginTop: 12 }}>
                        <span style={{ fontWeight: 700, color: C.green }}>{aulaForm.id ? "Editar aula" : aulaForm.trilha ? "Nova aula" : "Nova aula avulsa"}</span>
                        <label style={lbl}>Título<input value={aulaForm.titulo} onChange={(e) => setAulaForm({ ...aulaForm, titulo: e.target.value })} style={field} /></label>
                        {trilhas && trilhas.length ? <label style={lbl}>Trilha<select value={aulaForm.trilha || ""} onChange={(e) => setAulaForm({ ...aulaForm, trilha: e.target.value })} style={field}><option value="">Nenhuma (aula avulsa)</option>{trilhas.map((t) => <option key={t.id} value={t.id}>{t.titulo}</option>)}</select></label> : null}
                        <label style={lbl}>URL do vídeo no YouTube<input value={aulaForm.url} onChange={(e) => setAulaForm({ ...aulaForm, url: e.target.value })} placeholder="https://www.youtube.com/watch?v=..." style={field} /></label>
                        {aulaForm.url.trim() ? <span style={{ fontSize: 12, fontWeight: 600, color: ytId(aulaForm.url) ? C.green : C.red }}>{ytId(aulaForm.url) ? "✓ Vídeo reconhecido" : "URL não reconhecida — use o link de compartilhar do YouTube"}</span> : null}
                        <label style={lbl}>Descrição<textarea value={aulaForm.descricao} onChange={(e) => setAulaForm({ ...aulaForm, descricao: e.target.value })} rows={3} style={{ ...field, resize: "vertical" }} /></label>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button type="submit" disabled={busy} style={btn(C.green, C.white)}>Salvar aula</button>
                            <button type="button" onClick={() => setAulaForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button>
                        </div>
                    </form>
                ) : null}
                {!topo.length ? <div style={card}><span style={{ color: C.muted }}>Nenhuma aula publicada ainda.</span></div> : null}
                <ul style={{ listStyle: "none", margin: 0, padding: 0, ...stack(14) }}>
                {topoVis.map((it) => {
                    const idxOrig = topo.findIndex((x) => x.id === it.id)
                    if (it.tipo === "aula") return renderAula(it.a, idxOrig, "topo", topo, null, true)
                    const t = it.t
                    const on = aberta === t.id
                    const lista = aulasDe(t.id)
                    const feitas = lista.filter((a) => assist.indexOf(a.id) >= 0).length
                    const pct = lista.length ? Math.round((feitas / lista.length) * 100) : 0
                    const arrastando = !!arr && arr.ctx === "topo" && topo[arr.from] && topo[arr.from].id === t.id
                    const ctxT = "t:" + t.id
                    const listaItens = lista.map((a) => ({ tipo: "aula", id: a.id, ordem: a.ordem || 0 }))
                    const listaVis = previa(lista, ctxT)
                    return (
                        <li key={t.id} id={"trilha-" + t.id} data-ctx="topo" data-arrastando={arrastando ? "1" : "0"} style={{ ...card, padding: 0, gap: 0, overflow: "hidden", scrollMarginTop: 12, border: "2px solid " + (on || arrastando ? C.orange : C.lime), opacity: arrastando ? 0.6 : 1, boxShadow: arrastando ? "0 6px 18px rgba(10,46,21,0.18)" : "none" }}>
                            <div style={{ display: "flex", alignItems: "stretch", background: on ? C.cream : C.white }}>
                                {alca("topo", idxOrig, topo)}
                                <button type="button" aria-expanded={on} onClick={() => abrirTrilha(t.id)} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, padding: 18, paddingLeft: admin ? 4 : 18, background: "none", border: 0, cursor: "pointer", textAlign: "left", fontFamily: BODY, color: C.ink }}>
                                    {chev(on)}
                                    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                                        <span style={{ fontSize: 17, fontWeight: 700, color: C.green, lineHeight: 1.3 }}>{t.titulo}</span>
                                        {lista.length ? (
                                            <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                                <span style={{ flex: 1, height: 6, borderRadius: 999, background: C.line, overflow: "hidden" }}><span style={{ display: "block", width: pct + "%", height: "100%", background: C.orange, borderRadius: 999 }} /></span>
                                                <span style={{ fontSize: 13, color: C.muted, whiteSpace: "nowrap" }}>{feitas}/{lista.length} aulas</span>
                                            </span>
                                        ) : <span style={{ fontSize: 13, color: C.soft }}>Trilha · sem aulas ainda</span>}
                                    </span>
                                </button>
                            </div>
                            {on ? (
                                <div style={{ padding: "4px 14px 16px", ...stack(10) }}>
                                    {t.descricao ? <p style={{ margin: "0 4px", fontSize: 14, color: C.muted, lineHeight: 1.6, whiteSpace: "pre-line" }}>{t.descricao}</p> : null}
                                    {admin ? (
                                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "0 4px" }}>
                                            <button type="button" onClick={() => { setTrilhaForm({ id: t.id, titulo: t.titulo, descricao: t.descricao || "" }); rolar("form-trilha") }} style={small}>Editar trilha</button>
                                            <button type="button" onClick={() => delTrilha(t.id)} style={{ ...small, color: C.red }}>Excluir trilha</button>
                                        </div>
                                    ) : null}
                                    {!lista.length ? <span style={{ fontSize: 14, color: C.muted, padding: "0 4px" }}>Nenhuma aula nesta trilha ainda.</span> : null}
                                    <ol style={{ listStyle: "none", margin: 0, padding: 0, ...stack(8) }}>
                                        {listaVis.map((l) => { const io = lista.findIndex((x) => x.id === l.id); return renderAula(l, io, ctxT, listaItens, io + 1, false) })}
                                    </ol>
                                    {admin ? <button type="button" onClick={() => novaAula(t.id)} style={{ ...small, borderStyle: "dashed", minHeight: 40 }}>+ Nova aula nesta trilha</button> : null}
                                </div>
                            ) : null}
                        </li>
                    )
                })}
                </ul>
            </section>
                )
            })() : null}
            {tab === "treino" ? (<>
            {!caes.length ? (
                <div style={card}>
                    <span style={{ fontSize: 18, fontWeight: 700, color: C.green }}>Cadastre seu cão primeiro</span>
                    <p style={{ margin: 0, fontSize: 15, color: C.muted }}>O cronômetro registra o treino de cada cão.</p>
                    <button type="button" onClick={() => setTab("caes")} style={{ ...btn(C.orange, C.deep), alignSelf: "flex-start" }}>Cadastrar meu cão</button>
                </div>
            ) : null}
            <section aria-label="Exercícios da semana" style={stack(16)}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 14, color: C.muted }}>{exs.length} fase{exs.length === 1 ? "" : "s"} · {cao ? exs.filter((e) => isDone(cao.id, e.id)).length : 0} concluída{(cao ? exs.filter((e) => isDone(cao.id, e.id)).length : 0) === 1 ? "" : "s"}</span>
                    {admin ? <button type="button" onClick={() => setExForm({ id: null, titulo: "", instrucoes: "", minutos: "15", video: "" })} style={{ ...small, borderStyle: "dashed", minHeight: 40 }}>+ Novo exercício</button> : null}
                </div>
                {exForm ? (
                    <form id="form-ex" onSubmit={(e) => { e.preventDefault(); saveEx() }} style={{ ...card, border: "2px solid " + C.orange, scrollMarginTop: 12 }}>
                        <span style={{ fontWeight: 700, color: C.green }}>{exForm.id ? "Editar exercício" : "Novo exercício"}</span>
                        <label style={lbl}>Título da fase<input value={exForm.titulo} onChange={(e) => setExForm({ ...exForm, titulo: e.target.value })} placeholder="Ex.: Fase 3 · 30 min com visita" style={field} /></label>
                        {trilhas && trilhas.length ? <label style={lbl}>Trilha<select value={exForm.trilha || ""} onChange={(e) => setExForm({ ...exForm, trilha: e.target.value })} style={field}><option value="">Sem trilha (Outros exercícios)</option>{trilhas.map((t) => <option key={t.id} value={t.id}>{t.titulo}</option>)}</select></label> : null}
                        <label style={lbl}>Instruções<textarea value={exForm.instrucoes} onChange={(e) => setExForm({ ...exForm, instrucoes: e.target.value })} rows={5} style={{ ...field, resize: "vertical" }} /></label>
                        <label style={{ ...lbl, maxWidth: 180 }}>Meta em minutos<input type="number" min={1} value={exForm.minutos} onChange={(e) => setExForm({ ...exForm, minutos: e.target.value })} style={field} /></label>
                        <label style={lbl}>Vídeo de apoio (URL do YouTube, opcional)<input type="url" value={exForm.video} onChange={(e) => setExForm({ ...exForm, video: e.target.value })} placeholder="https://youtu.be/..." style={field} /></label>
                        {exForm.video.trim() ? <span style={{ fontSize: 12, fontWeight: 600, color: ytId(exForm.video) ? C.green : C.red }}>{ytId(exForm.video) ? "✓ Vídeo reconhecido" : "URL não reconhecida — use o link de compartilhar do YouTube"}</span> : null}
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="submit" disabled={busy} style={btn(C.green, C.white)}>Salvar exercício</button><button type="button" onClick={() => setExForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button></div>
                    </form>
                ) : null}
                {(() => {
                    const abertoEf = exAberto === "" ? (ex ? ex.id : "") : exAberto
                    const abrirEx = (id: string) => {
                        if (abertoEf === id) { setExAberto("-"); return }
                        setExId(id); setExAberto(id)
                        window.setTimeout(() => { const el = document.getElementById("ex-" + id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }) }, 80)
                    }
                    const renderFases = (lista: Exe[]) => (
                <ol style={{ listStyle: "none", margin: 0, padding: 0, ...stack(10) }}>
                    {lista.map((e, i) => {
                        const on = abertoEf === e.id && !!ex && ex.id === e.id, done = cao ? isDone(cao.id, e.id) : false
                        return (
                            <li key={e.id} id={"ex-" + e.id} style={{ ...card, padding: 0, gap: 0, overflow: "hidden", scrollMarginTop: 12, border: "2px solid " + (on ? C.orange : C.lime) }}>
                                <button type="button" aria-expanded={on} onClick={() => abrirEx(e.id)} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: 16, background: on ? C.cream : C.white, border: 0, cursor: "pointer", textAlign: "left", fontFamily: BODY, color: C.ink }}>
                                    <span aria-hidden="true" style={{ width: 32, height: 32, flex: "0 0 32px", borderRadius: 999, background: done ? C.green : on ? C.orange : C.lime, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: C.deep }}>{done ? <Check /> : i + 1}</span>
                                    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontWeight: 700, fontSize: 16, color: C.green, lineHeight: 1.3 }}>{e.titulo}</span><span style={{ fontSize: 13, color: C.soft }}>Meta: {fmtDur(e.minutos * 60)} · {done ? "Feito" : "A fazer"}</span></span>
                                    <span aria-hidden="true" style={{ display: "flex", transform: on ? "rotate(-90deg)" : "rotate(90deg)", transition: "transform 0.2s", color: C.soft }}><Icone nome="chevron" size={20} /></span>
                                </button>
                                {on && ex ? (
                                    <div style={{ padding: "4px 14px 16px", ...stack(16) }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "stretch" }}>
                        <div style={{ ...stack(14), flex: "1 1 340px", minWidth: 0 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                                <div style={kicker}>Instruções</div>
                                {admin ? <div style={{ display: "flex", gap: 6 }}><button type="button" onClick={() => setExForm({ id: ex.id, titulo: ex.titulo, instrucoes: ex.instrucoes, minutos: String(ex.minutos), video: ex.video_url || "", trilha: ex.trilha_id || "" })} style={small}>Editar</button><button type="button" onClick={() => delEx(ex.id)} style={{ ...small, color: C.red }}>Excluir</button></div> : null}
                            </div>
                            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, whiteSpace: "pre-line" }}>{ex.instrucoes || "Sem instruções ainda."}</p>
                            {ytId(ex.video_url || "") ? (
                                <div style={stack(8)}>
                                    <span style={{ fontSize: 14, fontWeight: 700, color: C.green }}>Vídeo de apoio</span>
                                    <div style={{ position: "relative", width: "100%", paddingTop: "56.25%", borderRadius: 16, overflow: "hidden", background: C.deep }}>
                                        <iframe key={ex.id} title={"Vídeo de apoio · " + ex.titulo} src={"https://www.youtube-nocookie.com/embed/" + ytId(ex.video_url || "") + "?rel=0&modestbranding=1"} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} />
                                    </div>
                                </div>
                            ) : null}
                            <div style={{ background: C.cream, borderRadius: 14, padding: "10px 14px", fontSize: 14, color: C.muted }}>Meta da fase: <strong style={{ color: C.green }}>{fmtDur(ex.minutos * 60)}</strong>.{ytId(ex.video_url || "") ? "" : " Dúvidas? Veja as aulas na aba Aulas."}</div>
                        </div>
                        <div style={{ flex: "1 1 300px", minWidth: 0, background: C.cream, borderRadius: 18, padding: 16, ...stack(12) }}>
                            {!cao ? (
                                <div style={{ ...stack(10), alignItems: "flex-start" }}>
                                    <span style={{ fontSize: 15, fontWeight: 600, color: C.ink }}>Cadastre seu cão para registrar a evolução.</span>
                                    <button type="button" onClick={() => setCaoForm({ id: null, nome: "" })} style={small}>+ Cadastrar cão</button>
                                </div>
                            ) : (
                                <>
                                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                                        <button type="button" aria-label={running ? "Pausar" : elapsed > 0 ? "Continuar" : "Iniciar treino"} onClick={() => setRunning((r) => !r)} style={{ width: 52, height: 52, flex: "0 0 52px", borderRadius: 999, border: 0, background: C.orange, color: C.deep, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                                            {running ? <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg> : <svg width={22} height={22} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>}
                                        </button>
                                        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                                            <span role="timer" aria-label={"Tempo do treino: " + fmt(elapsed)} style={{ fontFamily: DISPLAY, fontSize: 34, lineHeight: 1, color: C.green, fontVariantNumeric: "tabular-nums" }}>{fmt(elapsed)}</span>
                                            <span style={{ fontSize: 12, color: C.muted }}>meta {fmt(target)} · {cao.nome}</span>
                                        </div>
                                        {elapsed > 0 ? <button type="button" onClick={() => { setRunning(false); setElapsed(0) }} style={{ background: "none", border: 0, padding: 4, cursor: "pointer", fontFamily: BODY, fontSize: 13, fontWeight: 600, color: C.soft, textDecoration: "underline", textUnderlineOffset: 3 }}>Zerar</button> : null}
                                    </div>
                                    <div role="progressbar" aria-label="Progresso até a meta" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ring * 100)} style={{ height: 6, borderRadius: 999, background: C.line, overflow: "hidden" }}><div style={{ width: Math.round(ring * 100) + "%", height: "100%", background: ring >= 1 ? C.green : C.orange, borderRadius: 999, transition: "width 0.6s ease" }} /></div>
                                    <label style={lbl}>Observação (opcional)<input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ex.: latiu 2x no início" style={field} /></label>
                                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                                        <button type="button" disabled={elapsed <= 0 || busy} onClick={() => registrar(elapsed)} style={{ ...small, background: C.green, color: C.white, border: "1.5px solid " + C.green, opacity: elapsed > 0 ? 1 : 0.45 }}>Registrar treino</button>
                                        <button type="button" aria-expanded={manualAberto} onClick={() => setManualAberto((v) => !v)} style={small}>{manualAberto ? "Fechar" : "Informar minutos"}</button>
                                    </div>
                                    {manualAberto ? (
                                        <form onSubmit={(e) => { e.preventDefault(); registrar((parseInt(manualMin, 10) || 0) * 60) }} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
                                            <label style={{ ...lbl, flex: "0 0 110px" }}>Minutos<input type="number" min={1} value={manualMin} onChange={(e) => setManualMin(e.target.value)} style={field} /></label>
                                            <button type="submit" disabled={!(parseInt(manualMin, 10) > 0) || busy} style={{ ...small, minHeight: 44, opacity: parseInt(manualMin, 10) > 0 ? 1 : 0.5 }}>Adicionar</button>
                                        </form>
                                    ) : null}
                                    <button type="button" disabled={busy} onClick={() => toggleDone(ex.id)} style={{ ...small, alignSelf: "flex-start", background: isDone(cao.id, ex.id) ? C.lime : C.white, color: C.green, border: "1.5px solid " + (isDone(cao.id, ex.id) ? C.lime : C.orange) }}>{isDone(cao.id, ex.id) ? "✓ Fase concluída (desfazer)" : "Marcar fase como concluída"}</button>
                                </>
                            )}
                            {toast ? <div aria-live="polite" style={{ fontSize: 14, fontWeight: 600, color: C.green }}>{toast}</div> : <div aria-live="polite" />}
                        </div>
                    </div>
                                        {cao && ex ? (
                    <div style={{ ...stack(10), background: C.cream, borderRadius: 16, padding: 14 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 15, fontWeight: 700, color: C.green }}>Histórico</span>
                            {tEx.length ? <span style={{ fontSize: 13, color: C.muted }}>{tEx.length} treino(s) · {fmtDur(tEx.reduce((a, t) => a + t.segundos, 0))}</span> : null}
                        </div>
                        {tEx.length ? (
                            <ul style={{ listStyle: "none", margin: 0, padding: 0, ...stack(6) }}>
                                {tEx.map((t) => (
                                    <li key={t.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 12, border: "1.5px solid " + C.line, flexWrap: "wrap" }}>
                                        <span style={{ fontWeight: 700, color: C.green, minWidth: 70 }}>{fmtDur(t.segundos)}</span>
                                        <span style={{ fontSize: 13, color: C.soft }}>{fmtDate(t.data)}</span>
                                        <span style={{ fontSize: 14, flex: "1 1 160px" }}>{t.nota}</span>
                                        <button type="button" onClick={() => delTreino(t.id)} style={{ ...small, color: C.red }}>Excluir</button>
                                    </li>
                                ))}
                            </ul>
                        ) : <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Nenhum treino registrado ainda. Use o cronômetro ou informe os minutos.</p>}
                    </div>
                                        ) : null}
                                    </div>
                                ) : null}
                            </li>
                        )
                    })}
                </ol>
                    )
                    const semT = exs.filter((e) => !trilhas || !e.trilha_id || !trilhas.some((t) => t.id === e.trilha_id))
                    const gruposT: { id: string; titulo: string; lista: Exe[]; real: boolean }[] = trilhas === null
                        ? [{ id: "_todas", titulo: "Comando limitador", lista: exs, real: false }]
                        : [...trilhas.map((t) => ({ id: t.id, titulo: t.titulo, lista: exs.filter((e) => e.trilha_id === t.id), real: true })), ...(semT.length ? [{ id: "_sem", titulo: "Outros exercícios", lista: semT, real: false }] : [])]
                    const doEx = ex ? gruposT.find((gr) => gr.lista.some((e) => e.id === ex.id)) : undefined
                    const abertaT = treinoTrilha === "" ? (doEx ? doEx.id : gruposT.length ? gruposT[0].id : "") : treinoTrilha
                    const abrirTrilhaT = (id: string) => {
                        if (abertaT === id) { setTreinoTrilha("-"); return }
                        setTreinoTrilha(id); setExAberto("-")
                        window.setTimeout(() => { const el = document.getElementById("tt-" + id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }) }, 80)
                    }
                    return (<>
                        {gruposT.map((gr) => {
                            const aberta = abertaT === gr.id
                            const feitas = cao ? gr.lista.filter((e) => isDone(cao.id, e.id)).length : 0
                            const pct = gr.lista.length ? Math.round((feitas / gr.lista.length) * 100) : 0
                            return (
                                <div key={gr.id} id={"tt-" + gr.id} style={{ ...card, padding: 0, gap: 0, overflow: "hidden", scrollMarginTop: 12, border: "2px solid " + (aberta ? C.orange : C.lime) }}>
                                    <button type="button" aria-expanded={aberta} onClick={() => abrirTrilhaT(gr.id)} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: 18, background: aberta ? C.cream : C.white, border: 0, cursor: "pointer", textAlign: "left", fontFamily: BODY, color: C.ink }}>
                                        <span aria-hidden="true" style={{ display: "flex", transform: aberta ? "rotate(90deg)" : "none", transition: "transform 0.2s", color: C.green, flexShrink: 0 }}><Icone nome="chevron" size={20} /></span>
                                        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                                            <span style={{ fontSize: 17, fontWeight: 700, color: C.green, lineHeight: 1.3 }}>{gr.titulo}</span>
                                            {gr.lista.length ? (
                                                <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                                    <span style={{ flex: 1, height: 6, borderRadius: 999, background: C.line, overflow: "hidden" }}><span style={{ display: "block", width: pct + "%", height: "100%", background: C.orange, borderRadius: 999 }} /></span>
                                                    <span style={{ fontSize: 13, color: C.muted, whiteSpace: "nowrap" }}>{feitas}/{gr.lista.length} fases</span>
                                                </span>
                                            ) : <span style={{ fontSize: 13, color: C.soft }}>Exercícios em breve</span>}
                                        </span>
                                    </button>
                                    {aberta ? (
                                        <div style={{ padding: "4px 14px 16px", ...stack(10) }}>
                                            {gr.lista.length ? renderFases(gr.lista) : <span style={{ fontSize: 14, color: C.muted, padding: "0 4px" }}>Os exercícios desta trilha ainda vão ser publicados pelo adestrador.</span>}
                                            {admin ? <button type="button" onClick={() => { setExForm({ id: null, titulo: "", instrucoes: "", minutos: "15", video: "", trilha: gr.real ? gr.id : "" }); window.setTimeout(() => { const el = document.getElementById("form-ex"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }) }, 80) }} style={{ ...small, borderStyle: "dashed", minHeight: 40 }}>+ Novo exercício{gr.real ? " nesta trilha" : ""}</button> : null}
                                        </div>
                                    ) : null}
                                </div>
                            )
                        })}
                    </>)
                })()}
                {!exs.length ? <p style={{ margin: 0, color: C.muted }}>Nenhum exercício cadastrado.</p> : null}
            </section>
            {!wideA ? <AjudaExercicio nome={nomeExibicao(g)} cao={cao ? cao.nome : ""} exercicio={ex ? ex.titulo : ""} /> : null}
            </>) : null}
            {tab === "caes" ? (<>
            <VoltarMenu onClick={() => setTab("menu")} />
            <section aria-label="Seus cães" style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <div style={stack(4)}><div style={kicker}>Evolução por cão</div><span style={{ fontSize: 20, fontWeight: 700, color: C.green }}>Seus cães</span></div>
                    {cao && !caoForm ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" onClick={() => setCaoForm({ id: cao.id, nome: cao.nome })} style={small}>Renomear {cao.nome}</button><button type="button" onClick={() => delCao(cao)} style={{ ...small, color: C.red }}>Remover {cao.nome}</button></div> : null}
                </div>
                {cao && !caoForm ? <CaoFoto key={cao.id} cao={cao} uid={uid} editavel onChange={(u) => setCaes((cs) => cs.map((x) => (x.id === cao.id ? { ...x, foto_url: u } : x)))} /> : null}
                <div role="tablist" aria-label="Escolher cão" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {caes.map((c) => {
                        const active = cao && c.id === cao.id, dn = exs.filter((e) => isDone(c.id, e.id)).length
                        return (
                            <button key={c.id} type="button" role="tab" aria-selected={!!active} onClick={() => setCaoId(c.id)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 16px 8px 8px", borderRadius: 999, border: "2px solid " + (active ? C.green : C.lime), background: active ? C.green : C.white, color: active ? C.white : C.green, cursor: "pointer", fontFamily: BODY, minHeight: 44 }}>
                                <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 999, background: active ? C.orange : C.lime, color: C.deep, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, overflow: "hidden" }}>{c.foto_url ? <img src={c.foto_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : c.nome.charAt(0).toUpperCase()}</span>
                                <span style={{ fontWeight: 700, fontSize: 15 }}>{c.nome}</span>
                                <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.85 }}>{dn}/{exs.length}</span>
                            </button>
                        )
                    })}
                    {!caoForm ? <button type="button" onClick={() => setCaoForm({ id: null, nome: "" })} style={{ ...small, minHeight: 44, padding: "8px 16px", borderStyle: "dashed" }}>+ Cadastrar cão</button> : null}
                </div>
                {caoForm ? (
                    <form onSubmit={(e) => { e.preventDefault(); saveCao() }} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
                        <label style={{ ...lbl, flex: "1 1 220px" }}>{caoForm.id ? "Novo nome" : "Nome do cão"}<input autoFocus value={caoForm.nome} onChange={(e) => setCaoForm({ ...caoForm, nome: e.target.value })} placeholder="Ex.: Theo" style={field} /></label>
                        <button type="submit" disabled={busy} style={btn(C.green, C.white)}>{caoForm.id ? "Salvar" : "Cadastrar"}</button>
                        <button type="button" onClick={() => setCaoForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button>
                    </form>
                ) : null}
                {cao ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                        {[["Nível de " + cao.nome, String(doneCount + 1)], ["Pontos", String(doneCount * 100)], ["Fases concluídas", doneCount + " de " + exs.length], ["Treinos registrados", String(tCao.length)], ["Tempo treinado", totalTime ? fmtDur(totalTime) : "—"]].map(([k, v]) => (
                            <div key={k} style={{ flex: "1 1 150px", background: C.cream, borderRadius: 16, padding: "12px 16px" }}><div style={kicker}>{k}</div><div style={{ fontFamily: DISPLAY, fontSize: 28, lineHeight: 1.15, color: C.green, fontVariantNumeric: "tabular-nums" }}>{v}</div></div>
                        ))}
                    </div>
                ) : !caoForm ? <p style={{ margin: 0, fontSize: 15, color: C.muted }}>Cadastre seu cão para acompanhar a evolução dele nos exercícios.</p> : null}
            </section>
            </>) : null}
            {tab === "comunidade" ? <Comunidade /> : null}
            {tab === "menu" ? (<>
                <MenuLista itens={[
                    { icon: "pessoa", label: "Minha conta", desc: "Foto, e-mail e senha", onClick: () => setTab("conta") },
                    { icon: "pata", label: "Gerenciar cães", desc: caes.length ? caes.map((c) => c.nome).join(", ") : "Cadastre seu cão", onClick: () => setTab("caes") },
                    ...(bv && bv.ativo ? [{ icon: "livro", label: "Boas-vindas e e-book", desc: bv.ebook_titulo || "Mensagem do adestrador", onClick: () => setBvOpen(true) }] : []),
                    { icon: "suporte", label: "Suporte", desc: "Fale com o adestrador", onClick: () => setTab("suporte") },
                    { icon: "celular", label: "Adicionar à tela inicial", desc: "Abrir como app", onClick: () => setTab("instalar") },
                    ...(staff ? [{ icon: "grafico", label: "Painel do adestrador", desc: "Alunos, senhas e evolução", href: "/painel" }] : []),
                    { icon: "escudo", label: "Política de privacidade", desc: "Como cuidamos dos seus dados", href: "/privacidade" },
                    { icon: "sair", label: "Sair", onClick: sair, perigo: true },
                ]} />
                <p style={{ margin: "6px 0 0", textAlign: "center", fontSize: 12, color: C.soft, lineHeight: 1.7 }}>© {new Date().getFullYear()} Faunáticos. Todos os direitos reservados.<br />Desenvolvido por <a href="https://www.linkedin.com/in/cristianemartinsjeronimo/" target="_blank" rel="noopener noreferrer" style={{ color: C.green, fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>Cristiane Martins</a></p>
            </>) : null}
            {tab === "conta" ? (<>
                <VoltarMenu onClick={() => setTab("menu")} />
                <FotoPerfil uid={g.sess ? g.sess.uid : ""} foto={g.foto || ""} nome={nomeExibicao(g)} onChange={g.setFoto} />
                <ApelidoEditor atual={g.apelido || ""} padrao={nomePadrao(g)} onChange={g.setApelido} />
                <MinhaConta email={g.sess ? g.sess.email : ""} onClose={() => setTab("menu")} />
            </>) : null}
            {tab === "suporte" ? <Suporte staff={staff} nome={nomeExibicao(g)} cao={cao ? cao.nome : ""} /> : null}
            {tab === "instalar" ? (<>
                <VoltarMenu onClick={() => setTab("menu")} />
                <InstalarApp />
            </>) : null}
            {tab === "eventos" ? (
                <section aria-label="Eventos" style={stack(16)}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
                        <div style={stack(6)}><div style={kicker}>Agenda Faunáticos</div><h2 style={h2}>Próximos eventos</h2></div>
                        {admin && !evForm ? <button type="button" onClick={novoEv} style={{ ...small, borderStyle: "dashed", minHeight: 40 }}>+ Novo evento</button> : null}
                    </div>
                    {staff && !admin ? <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Para criar ou editar eventos, toque em <strong>Editar conteúdo</strong> acima.</p> : null}
                    {admin && !evForm ? (
                        <section aria-label="Integração com Google Agenda" style={{ ...card, border: "2px solid " + (agCfg ? C.lime : C.orange) }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                <div style={stack(4)}>
                                    <span style={{ fontWeight: 700, color: C.green }}>Google Agenda · só a equipe vê</span>
                                    <span style={{ fontSize: 14, color: C.muted, lineHeight: 1.5 }}>{agCfg ? "Conectado à agenda de " + (agCfg.conta || "uma conta Google") + ". Eventos online ganham link do Meet automático e você pode convidar os alunos por e-mail." : "Desconectado. Conecte para criar o link do Meet sozinho e convidar os alunos por e-mail."}</span>
                                </div>
                                {!agForm ? (
                                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                        <button type="button" onClick={() => setAgForm({ url: agCfg ? agCfg.url : "", segredo: agCfg ? agCfg.segredo : "" })} style={small}>{agCfg ? "Trocar conta" : "Conectar"}</button>
                                        {agCfg ? <button type="button" disabled={busy} onClick={desligarAgenda} style={{ ...small, color: C.red }}>Desconectar</button> : null}
                                    </div>
                                ) : null}
                            </div>
                            {agForm ? (
                                <form onSubmit={(e) => { e.preventDefault(); salvarAgenda() }} style={stack(10)}>
                                    <label style={lbl}>Endereço do app da Web (Apps Script)<input type="url" required value={agForm.url} onChange={(e) => setAgForm({ ...agForm, url: e.target.value })} placeholder="https://script.google.com/macros/s/…/exec" style={field} /></label>
                                    <label style={lbl}>Chave da integração<input required value={agForm.segredo} onChange={(e) => setAgForm({ ...agForm, segredo: e.target.value })} placeholder="A chave escrita no script (SEGREDO)" autoComplete="off" style={field} /></label>
                                    <span style={{ fontSize: 12, color: C.soft, lineHeight: 1.5 }}>Os eventos vão para a agenda da conta Google dona do script. Para trocar de conta, publique o script na conta nova e cole aqui o novo endereço.</span>
                                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="submit" disabled={busy} style={btn(C.green, C.white)}>{busy ? "Testando…" : "Testar e salvar"}</button><button type="button" onClick={() => setAgForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button></div>
                                </form>
                            ) : null}
                        </section>
                    ) : null}
                    {evForm ? (
                        <form id="form-evento" onSubmit={(e) => { e.preventDefault(); salvarEv() }} style={{ ...card, border: "2px solid " + C.orange, scrollMarginTop: 90 }}>
                            <span style={{ fontWeight: 700, color: C.green }}>{evForm.id ? "Editar evento" : "Novo evento"}</span>
                            <div role="radiogroup" aria-label="Formato" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                {[["online", "Online · Google Meet"], ["presencial", "Presencial"]].map(([v, t]) => { const on = evForm.formato === v; return <button key={v} type="button" role="radio" aria-checked={on} onClick={() => setEvForm({ ...evForm, formato: v })} style={on ? { ...small, background: C.green, color: C.white, border: "1.5px solid " + C.green } : small}>{t}</button> })}
                            </div>
                            <label style={lbl}>Nome do evento<input required value={evForm.titulo} onChange={(e) => setEvForm({ ...evForm, titulo: e.target.value })} placeholder={evForm.formato === "online" ? "Ex.: Aula ao vivo · dúvidas da semana" : "Ex.: Encontro no parque · socialização"} style={field} /></label>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                                <label style={{ ...lbl, flex: "1 1 150px" }}>Data<input type="date" required value={evForm.data} onChange={(e) => setEvForm({ ...evForm, data: e.target.value })} style={field} /></label>
                                <label style={{ ...lbl, flex: "1 1 110px" }}>Hora<input type="time" required value={evForm.hora} onChange={(e) => setEvForm({ ...evForm, hora: e.target.value })} style={field} /></label>
                                <label style={{ ...lbl, flex: "1 1 120px" }}>Duração<select value={evForm.duracao} onChange={(e) => setEvForm({ ...evForm, duracao: e.target.value })} style={field}>{["30", "45", "60", "90", "120", "180", "240"].map((m) => <option key={m} value={m}>{durTxt(parseInt(m, 10))}</option>)}</select></label>
                            </div>
                            {evForm.formato === "online" ? (
                                <div style={stack(8)}>
                                    <label style={lbl}>Link do Google Meet<input type="url" value={evForm.link} onChange={(e) => setEvForm({ ...evForm, link: e.target.value })} placeholder={agCfg ? "Deixe em branco: o link é criado ao salvar" : "https://meet.google.com/abc-defg-hij"} style={field} /></label>
                                    {agCfg ? <span style={{ fontSize: 12, color: C.soft, lineHeight: 1.5 }}>Google Agenda conectado: ao salvar, o evento vai para a agenda de {agCfg.conta || "sua conta Google"} e o link do Meet é criado sozinho. Para usar outra reunião, cole o link aqui.</span> : null}
                                    {agCfg ? null : <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                                        <a href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer" style={{ ...small, textDecoration: "none", display: "inline-flex", alignItems: "center", background: C.blue, color: C.white, border: "1.5px solid " + C.blue }}>Criar reunião no Meet</a>
                                        <span style={{ fontSize: 12, color: C.soft, lineHeight: 1.5 }}>Abre o Meet numa aba nova. Copie o link da reunião e cole aqui. Pode deixar em branco e colar depois.</span>
                                    </div>}
                                </div>
                            ) : (
                                <>
                                    <label style={lbl}>Local<input value={evForm.local} onChange={(e) => setEvForm({ ...evForm, local: e.target.value })} placeholder="Ex.: Parque Pedra da Cebola" style={field} /></label>
                                    <label style={lbl}>Link (mapa ou inscrição, opcional)<input type="url" value={evForm.link} onChange={(e) => setEvForm({ ...evForm, link: e.target.value })} placeholder="https://" style={field} /></label>
                                </>
                            )}
                            <label style={lbl}>Descrição<textarea rows={4} value={evForm.descricao} onChange={(e) => setEvForm({ ...evForm, descricao: e.target.value })} placeholder="O que vai rolar, o que levar, para quem é…" style={{ ...field, resize: "vertical", fontFamily: BODY }} /></label>
                            <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, cursor: "pointer" }}><input type="checkbox" checked={evForm.ativo} onChange={(e) => setEvForm({ ...evForm, ativo: e.target.checked })} style={{ width: 20, height: 20 }} />Visível para os alunos</label>
                            {agCfg ? (
                                <label style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 15, cursor: "pointer" }}><input type="checkbox" checked={evForm.convidar} onChange={(e) => setEvForm({ ...evForm, convidar: e.target.checked })} style={{ width: 20, height: 20, flexShrink: 0, marginTop: 1 }} /><span style={stack(2)}><span>Enviar convite por e-mail para os alunos ativos</span><span style={{ fontSize: 12, color: C.soft, lineHeight: 1.5 }}>O Google manda o convite e o evento entra na agenda de cada aluno. Um aluno não vê o e-mail dos outros. {evForm.id && evForm.convidar ? "Mudanças de data ou horário também são avisadas." : ""}</span></span></label>
                            ) : null}
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="submit" disabled={busy} style={btn(C.green, C.white)}>Salvar evento</button><button type="button" onClick={() => setEvForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button></div>
                        </form>
                    ) : null}
                    {futuros.length ? futuros.map((e) => cardEv(e)) : (
                        <div style={{ ...card, alignItems: "center", textAlign: "center" }}>
                            <span style={{ color: C.orange, display: "flex" }}><Icone nome="calendario" size={34} /></span>
                            <span style={{ fontSize: 17, fontWeight: 700, color: C.green }}>Nenhum evento marcado por enquanto</span>
                            <span style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>Quando o adestrador marcar encontros, aulas ao vivo ou workshops, eles aparecem aqui.</span>
                        </div>
                    )}
                    {passados.length ? <button type="button" onClick={() => setVerPassados((v) => !v)} style={{ ...small, alignSelf: "flex-start" }}>{verPassados ? "Ocultar" : "Ver"} eventos que já aconteceram ({passados.length})</button> : null}
                    {verPassados ? passados.map((e) => cardEv(e, true)) : null}
                </section>
            ) : null}
            {toast && !(cao && ex) ? <div aria-live="polite" style={{ fontSize: 14, fontWeight: 600, color: C.green }}>{toast}</div> : null}
        </AppShell>
    )
}

// ================== PAGAMENTOS (InfinitePay) ==================
const FN_PAG = SB + "/functions/v1/pagamentos"
async function pag(body: any): Promise<any> {
    const r = await fetch(FN_PAG, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify(body) })
    let j: any = null
    try { j = await r.json() } catch (e) {}
    if (!r.ok) throw new Error((j && j.erro) || "Não consegui falar com o servidor de pagamentos. Tente de novo.")
    return j || {}
}
type Plano = { id: string; nome: string; descricao: string; preco_centavos: number; periodo: string; ativo: boolean; ordem: number }
type Pedido = { id: string; plano_nome: string; periodo: string; valor_centavos: number; nome: string; email: string; whatsapp: string; status: string; checkout_url: string; receipt_url: string; capture_method: string; pago_em: string; acesso_criado: boolean; criado_em: string }
const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const periodoTxt = (p: string) => (p === "mensal" ? "por mês" : p === "anual" ? "por ano" : "pagamento único")
const periodoNome = (p: string) => (p === "mensal" ? "Mensal" : p === "anual" ? "Anual" : "Único")
const metodoTxt = (m: string) => (m === "pix" ? "Pix" : m === "credit_card" ? "Cartão de crédito" : m || "")

// ================== TELA: MATRÍCULA ==================
function TelaMatricula() {
    const qs = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams("")
    const pedido = qs.get("pedido") || ""
    const tok = qs.get("t") || ""
    const [planos, setPlanos] = React.useState<Plano[] | null>(null)
    const [plano, setPlano] = React.useState("")
    const [nome, setNome] = React.useState("")
    const [email, setEmail] = React.useState("")
    const [whats, setWhats] = React.useState("")
    const [aceite, setAceite] = React.useState(false)
    const [busy, setBusy] = React.useState(false)
    const [erro, setErro] = React.useState("")
    const [st, setSt] = React.useState<null | { status: string; nome: string; email: string; plano: string; tem_login: boolean }>(null)
    const [tentativas, setTentativas] = React.useState(0)
    const [senha, setSenha] = React.useState("")
    const [senha2, setSenha2] = React.useState("")
    const [ok, setOk] = React.useState("")
    const [verPolitica, setVerPolitica] = React.useState(false)
    const RASC_MAT = "faunaticos-rascunho-matricula"
    React.useEffect(() => {
        const r = lerRascunho(RASC_MAT)
        if (r) { if (r.nome) setNome(r.nome); if (r.email) setEmail(r.email); if (r.whats) setWhats(r.whats); if (r.aceite) setAceite(true) }
    }, [])
    React.useEffect(() => { if (!pedido) salvarRascunho(RASC_MAT, { nome, email, whats, aceite }) }, [nome, email, whats, aceite])

    React.useEffect(() => {
        if (pedido) return
        ;(async () => {
            try {
                const r = await fetch(SB + "/rest/v1/planos?ativo=eq.true&select=*&order=ordem.asc,preco_centavos.asc", { headers: { apikey: KEY } })
                const j = await r.json()
                const lista: Plano[] = Array.isArray(j) ? j : []
                setPlanos(lista)
                const pref = (qs.get("plano") || "").toLowerCase()
                const alvo = lista.find((p) => p.id === pref) || lista.find((p) => p.periodo === pref)
                if (lista.length) setPlano((alvo || lista[0]).id)
            } catch (e) { setPlanos([]) }
        })()
    }, [])

    const consultar = React.useCallback(async () => {
        try {
            const j = await pag({ acao: "status", pedido, t: tok, transaction_nsu: qs.get("transaction_nsu") || undefined, slug: qs.get("slug") || undefined })
            setSt(j); setErro("")
            return j
        } catch (e: any) { setErro(e.message); return null }
    }, [pedido, tok])

    React.useEffect(() => {
        if (!pedido) return
        let vivo = true
        let n = 0
        const tick = async () => {
            if (!vivo) return
            const j = await consultar()
            n++; setTentativas(n)
            if (vivo && j && j.status === "pendente" && n < 20) window.setTimeout(tick, 4000)
        }
        tick()
        return () => { vivo = false }
    }, [pedido, consultar])

    const pagar = async () => {
        setErro("")
        if (!plano) { setErro("Escolha um plano."); return }
        if (!nome.trim()) { setErro("Informe o seu nome."); return }
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setErro("Confira o e-mail."); return }
        if (soDigitos(whats).length < 10) { setErro("Informe o WhatsApp com DDD."); return }
        if (!aceite) { setErro("Para continuar, aceite a Política de Privacidade."); return }
        setBusy(true)
        try {
            const j = await pag({ acao: "criar", plano_id: plano, nome: nome.trim(), email: email.trim().toLowerCase(), whatsapp: soDigitos(whats) })
            if (!j.url) throw new Error("Não consegui abrir o pagamento agora.")
            window.location.href = j.url
        } catch (e: any) { setErro(e.message); setBusy(false) }
    }

    const criarSenha = async () => {
        if (!st) return
        if (senha.length < 6) { setErro("A senha precisa ter pelo menos 6 caracteres."); return }
        if (senha !== senha2) { setErro("As senhas não são iguais."); return }
        setBusy(true); setErro("")
        try {
            await pag({ acao: "senha", pedido, t: tok, senha })
            setOk("Tudo certo! Entrando…")
            await loginSenha(st.email, senha)
            setTimeout(() => go("/area-do-aluno"), 600)
        } catch (e: any) { setErro(e.message); setBusy(false) }
    }

    const caixa: React.CSSProperties = { ...card, width: "100%", maxWidth: 520, margin: "0 auto", boxSizing: "border-box", padding: 32, gap: 18, fontFamily: BODY, color: C.ink }
    const cabeca = (titulo: string, sub: string) => (
        <div style={stack(6)}>
            <div style={kicker}>Matrícula</div>
            <h1 style={{ ...h2, fontSize: 40 }}>{titulo}</h1>
            <p style={{ margin: 0, fontSize: 15, color: C.muted, lineHeight: 1.6 }}>{sub}</p>
        </div>
    )

    // ---------- volta do pagamento ----------
    if (pedido) {
        if (!st && !erro) return <Loading text="Conferindo o seu pagamento…" />
        if (!st) return <div style={caixa}>{cabeca("Ops", "Não encontrei essa matrícula.")}<Msg kind="erro">{erro}</Msg><a href="/matricula" style={{ ...btn(C.orange, C.deep), textDecoration: "none", textAlign: "center" }}>Voltar para os planos</a></div>
        const primeiro = primeiroNome(st.nome)
        if (st.status === "pago" && st.tem_login && !ok) return (
            <div style={caixa}>
                {cabeca("Pagamento confirmado! 🎉", "Obrigado" + (primeiro ? ", " + primeiro : "") + "! O plano " + st.plano + " já está liberado. Você já tem login com " + st.email + ", então é só entrar com a sua senha.")}
                <a href="/entrar" style={{ ...btn(C.orange, C.deep), textDecoration: "none", textAlign: "center" }}>Entrar na área do aluno</a>
            </div>
        )
        if (st.status === "pago") return (
            <div style={caixa}>
                {cabeca("Pagamento confirmado! 🎉", "Obrigado" + (primeiro ? ", " + primeiro : "") + "! Falta só criar a sua senha para entrar na área do aluno.")}
                {erro ? <Msg kind="erro">{erro}</Msg> : null}
                {ok ? <Msg kind="ok">{ok}</Msg> : null}
                <form onSubmit={(e) => { e.preventDefault(); if (!busy) criarSenha() }} style={stack(14)}>
                    <label style={lbl}>Seu e-mail de acesso<input type="email" value={st.email} readOnly autoComplete="username" style={{ ...field, background: C.cream, color: C.muted }} /></label>
                    <label style={lbl}>Crie uma senha<input type="password" required autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} style={field} /></label>
                    <label style={lbl}>Confirme a senha<input type="password" required autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} style={field} /></label>
                    <button type="submit" disabled={busy} style={{ ...btn(C.orange, C.deep), width: "100%", opacity: busy ? 0.6 : 1 }}>{busy ? "Criando…" : "Criar senha e entrar"}</button>
                </form>
            </div>
        )
        if (st.status === "cancelado") return (
            <div style={caixa}>
                {cabeca("Pagamento não concluído", "Essa tentativa de pagamento foi cancelada. Você pode tentar de novo quando quiser.")}
                <a href="/matricula" style={{ ...btn(C.orange, C.deep), textDecoration: "none", textAlign: "center" }}>Tentar de novo</a>
            </div>
        )
        return (
            <div style={caixa}>
                {cabeca("Aguardando o pagamento", "Assim que a InfinitePay confirmar, esta tela avança sozinha. No Pix costuma levar poucos segundos.")}
                {erro ? <Msg kind="erro">{erro}</Msg> : null}
                <Msg kind="info">{tentativas >= 20 ? "Ainda não recebi a confirmação. Se você já pagou, toque em verificar de novo daqui a pouco." : "Conferindo… (" + tentativas + ")"}</Msg>
                <button type="button" disabled={busy} onClick={async () => { setBusy(true); await consultar(); setBusy(false) }} style={{ ...btn(C.orange, C.deep), ...BTN_SOLTO }}>Já paguei, verificar de novo</button>
                <a href="/matricula" style={{ fontSize: 13, color: C.soft, textAlign: "center", textDecoration: "underline", textUnderlineOffset: 3 }}>Escolher outro plano</a>
            </div>
        )
    }

    // ---------- escolha do plano ----------
    if (!planos) return <Loading text="Carregando planos…" />
    return (
        <div style={caixa}>
            {cabeca("Faça sua matrícula", "Escolha o plano, preencha seus dados e pague com Pix ou cartão. Assim que o pagamento for confirmado, você cria sua senha e já entra na área do aluno.")}
            {erro ? <Msg kind="erro">{erro}</Msg> : null}
            {!planos.length ? <Msg kind="info">As matrículas online ainda não estão abertas. Fale com o adestrador pelo WhatsApp.</Msg> : (
                <form onSubmit={(e) => { e.preventDefault(); if (!busy) pagar() }} style={stack(14)}>
                    <div role="radiogroup" aria-label="Planos" style={stack(10)}>
                        {planos.map((p) => {
                            const sel = p.id === plano
                            return (
                                <button key={p.id} type="button" role="radio" aria-checked={sel} onClick={() => setPlano(p.id)} style={{ textAlign: "left", cursor: "pointer", fontFamily: BODY, padding: "14px 16px", borderRadius: 16, border: "2px solid " + (sel ? C.green : C.lime), background: sel ? "#F2F6E4" : C.white, display: "flex", alignItems: "center", gap: 12 }}>
                                    <span aria-hidden style={{ width: 20, height: 20, borderRadius: 10, border: "2px solid " + C.green, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{sel ? <span style={{ width: 10, height: 10, borderRadius: 5, background: C.green }} /> : null}</span>
                                    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                                        <span style={{ fontWeight: 700, color: C.ink, fontSize: 16 }}>{p.nome}</span>
                                        {p.descricao ? <span style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>{p.descricao}</span> : null}
                                    </span>
                                    <span style={{ textAlign: "right", flexShrink: 0 }}>
                                        <span style={{ display: "block", fontWeight: 700, color: C.green, fontSize: 17 }}>{reais(p.preco_centavos)}</span>
                                        <span style={{ display: "block", fontSize: 12, color: C.soft }}>{periodoTxt(p.periodo)}</span>
                                    </span>
                                </button>
                            )
                        })}
                    </div>
                    <label style={lbl}>Nome completo<input required autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} style={field} /></label>
                    <label style={lbl}>E-mail<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={field} /><span style={{ display: "block", fontWeight: 400, fontSize: 12, color: C.soft, marginTop: 4 }}>Será o seu login na área do aluno.</span></label>
                    <label style={lbl}>WhatsApp com DDD<input type="tel" required autoComplete="tel" inputMode="tel" placeholder="(27) 99999-9999" value={whats} onChange={(e) => setWhats(e.target.value)} style={field} /></label>
                    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, color: C.muted, lineHeight: 1.5, cursor: "pointer" }}>
                        <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18, accentColor: C.green, flexShrink: 0 }} />
                        <span>Li e aceito a <LinkPolitica abrir={() => setVerPolitica(true)} style={{ color: C.green, fontWeight: 600 }}>Política de Privacidade</LinkPolitica>.</span>
                    </label>
                    <button type="submit" disabled={busy} style={{ ...btn(C.orange, C.deep), ...BTN_SOLTO, opacity: busy ? 0.6 : 1 }}>{busy ? "Abrindo o pagamento…" : "Ir para o pagamento"}</button>
                    <p style={{ margin: 0, fontSize: 12, color: C.soft, textAlign: "center", lineHeight: 1.5 }}>Pagamento seguro processado pela InfinitePay. Você volta para cá automaticamente.</p>
                    <a href="/entrar" style={{ fontSize: 13, color: C.soft, textAlign: "center", textDecoration: "underline", textUnderlineOffset: 3 }}>Já é aluno? Entrar</a>
                </form>
            )}
            {verPolitica ? <PoliticaModal onClose={() => setVerPolitica(false)} /> : null}
        </div>
    )
}

// ================== PAINEL: VENDAS ==================
function Vendas({ onVoltar }: { onVoltar: () => void }) {
    const [cfg, setCfg] = React.useState<{ infinite_handle: string; ativo: boolean } | null>(null)
    const [planos, setPlanos] = React.useState<Plano[]>([])
    const [pedidos, setPedidos] = React.useState<Pedido[]>([])
    const [loaded, setLoaded] = React.useState(false)
    const [msg, setMsg] = React.useState<{ k: "ok" | "erro"; t: string } | null>(null)
    const [busy, setBusy] = React.useState(false)
    const [handle, setHandle] = React.useState("")
    const [pf, setPf] = React.useState<null | { id: string | null; nome: string; descricao: string; preco: string; periodo: string; ativo: boolean; ordem: string }>(null)
    const [filtro, setFiltro] = React.useState("todos")

    const load = React.useCallback(async () => {
        try {
            const [c, p, o] = await Promise.all([
                db("GET", "pagamento_config?id=eq.1&select=*"),
                db("GET", "planos?select=*&order=ordem.asc,preco_centavos.asc"),
                db("GET", "pedidos?select=*&order=criado_em.desc&limit=300"),
            ])
            const c0 = c && c[0] ? c[0] : { infinite_handle: "", ativo: false }
            setCfg(c0); setHandle(c0.infinite_handle || ""); setPlanos(p || []); setPedidos(o || [])
        } catch (e: any) { setMsg({ k: "erro", t: e.message }) }
        setLoaded(true)
    }, [])
    React.useEffect(() => { load() }, [load])
    React.useEffect(() => { if (!msg) return; const t = window.setTimeout(() => setMsg(null), 4500); return () => window.clearTimeout(t) }, [msg])

    const act = async (fn: () => Promise<any>, okT: string) => { setBusy(true); try { await fn(); await load(); setMsg({ k: "ok", t: okT }) } catch (e: any) { setMsg({ k: "erro", t: e.message }) } setBusy(false) }
    const site = typeof window !== "undefined" ? window.location.origin : ""
    const linkMat = site + "/matricula"
    const copiar = async (t: string) => { try { await navigator.clipboard.writeText(t); setMsg({ k: "ok", t: "Link copiado!" }) } catch (e) { window.prompt("Copie o link:", t) } }

    const salvarCfg = (ativo: boolean) => {
        const h = handle.trim().split("$").join("").split("@").join("")
        if (ativo && !h) { setMsg({ k: "erro", t: "Informe a InfiniteTag antes de abrir as matrículas." }); return }
        act(() => db("PATCH", "pagamento_config?id=eq.1", { infinite_handle: h, ativo }), ativo ? "Matrículas online abertas!" : "Configuração salva.")
    }
    const salvarPlano = () => {
        if (!pf) return
        const cent = Math.round(Number(pf.preco.split(".").join("").split(",").join(".").split("R$").join("").trim()) * 100)
        if (!pf.nome.trim()) { setMsg({ k: "erro", t: "Dê um nome ao plano." }); return }
        if (!(cent >= 100)) { setMsg({ k: "erro", t: "O valor mínimo é R$ 1,00." }); return }
        const body = { nome: pf.nome.trim(), descricao: pf.descricao.trim(), preco_centavos: cent, periodo: pf.periodo, ativo: pf.ativo, ordem: Number(pf.ordem) || 0 }
        const f = pf
        act(async () => { if (f.id) await db("PATCH", "planos?id=eq." + f.id, body); else await db("POST", "planos", body); setPf(null) }, f.id ? "Plano atualizado!" : "Plano criado!")
    }
    const apagarPlano = (p: Plano) => { if (window.confirm("Apagar o plano \"" + p.nome + "\"? Os pedidos já feitos continuam registrados. Para só esconder, desative.")) act(() => db("DELETE", "planos?id=eq." + p.id), "Plano apagado!") }
    const apagarPedido = (o: Pedido) => { if (window.confirm("Apagar o registro do pedido de " + o.nome + "? Isso não estorna nem cancela o pagamento na InfinitePay.")) act(() => db("DELETE", "pedidos?id=eq." + o.id), "Pedido apagado!") }
    const cancelarPedido = (o: Pedido) => act(() => db("PATCH", "pedidos?id=eq." + o.id, { status: "cancelado" }), "Pedido marcado como cancelado!")

    const pequeno: React.CSSProperties = { fontFamily: BODY, fontSize: 13, fontWeight: 600, padding: "7px 12px", borderRadius: 999, border: "2px solid " + C.lime, background: C.white, color: C.green, cursor: "pointer" }
    if (!loaded) return <Loading text="Carregando vendas…" />

    const pagos = pedidos.filter((o) => o.status === "pago")
    const ini = new Date(); ini.setDate(1); ini.setHours(0, 0, 0, 0)
    const pagosMes = pagos.filter((o) => new Date(o.pago_em || o.criado_em).getTime() >= ini.getTime())
    const totalMes = pagosMes.reduce((a, o) => a + o.valor_centavos, 0)
    const lista = pedidos.filter((o) => filtro === "todos" || o.status === filtro)
    const corSt = (s: string) => (s === "pago" ? C.green : s === "cancelado" ? C.red : C.orange)
    const nomeSt = (s: string) => (s === "pago" ? "Pago" : s === "cancelado" ? "Cancelado" : "Aguardando")
    const aberto = !!(cfg && cfg.ativo && cfg.infinite_handle)

    return (<>
        <VoltarMenu onClick={onVoltar} />
        {msg ? <Msg kind={msg.k}>{msg.t}</Msg> : null}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            {[["Vendas no mês", String(pagosMes.length)], ["Recebido no mês", reais(totalMes)], ["Aguardando", String(pedidos.filter((o) => o.status === "pendente").length)]].map(([t, v]) => (
                <div key={t} style={{ ...card, flex: "1 1 140px", padding: 18, gap: 4 }}>
                    <span style={{ fontSize: 12, color: C.muted, fontWeight: 600 }}>{t}</span>
                    <span style={{ fontSize: 24, fontWeight: 700, color: C.green }}>{v}</span>
                </div>
            ))}
        </div>

        <section aria-label="Pagamento online" style={card}>
            <div style={kicker}>Pagamento online · InfinitePay</div>
            <span style={{ fontSize: 20, fontWeight: 700, color: C.green }}>{aberto ? "Matrículas abertas" : "Matrículas fechadas"}</span>
            <p style={{ margin: 0, fontSize: 14, color: C.muted, lineHeight: 1.6 }}>O aluno escolhe o plano em <b>/matricula</b>, paga com Pix ou cartão na InfinitePay e, quando o pagamento é confirmado, o acesso é liberado sozinho e ele cria a própria senha.</p>
            <label style={lbl}>InfiniteTag (sem o $)<input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="ex.: faunaticos" autoCapitalize="none" autoCorrect="off" spellCheck={false} style={field} /><span style={{ display: "block", fontWeight: 400, fontSize: 12, color: C.soft, marginTop: 4 }}>Fica no app da InfinitePay, no seu perfil. O dinheiro cai na conta dessa InfiniteTag.</span></label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                <button type="button" disabled={busy} onClick={() => salvarCfg(!!(cfg && cfg.ativo))} style={pequeno}>Salvar InfiniteTag</button>
                <button type="button" disabled={busy} onClick={() => salvarCfg(!(cfg && cfg.ativo))} style={{ ...pequeno, background: cfg && cfg.ativo ? C.white : C.orange, color: cfg && cfg.ativo ? C.red : C.deep, borderColor: cfg && cfg.ativo ? C.lime : C.orange }}>{cfg && cfg.ativo ? "Fechar matrículas" : "Abrir matrículas"}</button>
                <button type="button" onClick={() => copiar(linkMat)} style={pequeno}>Copiar link da matrícula</button>
                <a href="/matricula" target="_blank" rel="noopener noreferrer" style={{ ...pequeno, textDecoration: "none" }}>Abrir página</a>
            </div>
        </section>

        <section aria-label="Planos" style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div style={stack(2)}><div style={kicker}>Planos</div><span style={{ fontSize: 20, fontWeight: 700, color: C.green }}>{planos.length} plano{planos.length === 1 ? "" : "s"}</span></div>
                {!pf ? <button type="button" onClick={() => setPf({ id: null, nome: "", descricao: "", preco: "", periodo: "mensal", ativo: true, ordem: String(planos.length + 1) })} style={{ ...btn(C.orange, C.deep), padding: "10px 18px", fontSize: 14 }}>+ Novo plano</button> : null}
            </div>
            {pf ? (
                <form onSubmit={(e) => { e.preventDefault(); if (!busy) salvarPlano() }} style={{ ...stack(12), background: C.cream, borderRadius: 16, padding: 16 }}>
                    <span style={{ fontWeight: 700, color: C.green }}>{pf.id ? "Editar plano" : "Novo plano"}</span>
                    <label style={lbl}>Nome<input value={pf.nome} onChange={(e) => setPf({ ...pf, nome: e.target.value })} placeholder="Ex.: Plano mensal" maxLength={60} style={field} /></label>
                    <label style={lbl}>Descrição (opcional)<input value={pf.descricao} onChange={(e) => setPf({ ...pf, descricao: e.target.value })} placeholder="O que está incluso" maxLength={160} style={field} /></label>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <label style={{ ...lbl, flex: "1 1 120px" }}>Valor (R$)<input inputMode="decimal" value={pf.preco} onChange={(e) => setPf({ ...pf, preco: e.target.value })} placeholder="1,00" style={field} /></label>
                        <label style={{ ...lbl, flex: "1 1 120px" }}>Cobrança<select value={pf.periodo} onChange={(e) => setPf({ ...pf, periodo: e.target.value })} style={field}><option value="mensal">Mensal</option><option value="anual">Anual</option><option value="unico">Pagamento único</option></select></label>
                        <label style={{ ...lbl, flex: "0 1 90px" }}>Ordem<input inputMode="numeric" value={pf.ordem} onChange={(e) => setPf({ ...pf, ordem: e.target.value })} style={field} /></label>
                    </div>
                    <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: C.muted }}><input type="checkbox" checked={pf.ativo} onChange={(e) => setPf({ ...pf, ativo: e.target.checked })} style={{ width: 18, height: 18, accentColor: C.green }} />Aparece na página de matrícula</label>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <button type="submit" disabled={busy} style={{ ...btn(C.orange, C.deep), padding: "10px 18px", fontSize: 14 }}>Salvar plano</button>
                        <button type="button" onClick={() => setPf(null)} style={pequeno}>Cancelar</button>
                    </div>
                </form>
            ) : null}
            <ul style={{ listStyle: "none", margin: 0, padding: 0, ...stack(10) }}>
                {planos.map((p) => (
                    <li key={p.id} style={{ border: "2px solid " + C.lime, borderRadius: 16, padding: 14, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", opacity: p.ativo ? 1 : 0.6 }}>
                        <div style={{ flex: "1 1 180px", minWidth: 0, ...stack(2) }}>
                            <span style={{ fontWeight: 700, color: C.ink }}>{p.nome}{p.ativo ? "" : " · oculto"}</span>
                            <span style={{ fontSize: 13, color: C.muted }}>{reais(p.preco_centavos)} · {periodoTxt(p.periodo)}{p.descricao ? " · " + p.descricao : ""}</span>
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button type="button" onClick={() => setPf({ id: p.id, nome: p.nome, descricao: p.descricao || "", preco: (p.preco_centavos / 100).toFixed(2).split(".").join(","), periodo: p.periodo, ativo: p.ativo, ordem: String(p.ordem || 0) })} style={pequeno}>Editar</button>
                            <button type="button" disabled={busy} onClick={() => act(() => db("PATCH", "planos?id=eq." + p.id, { ativo: !p.ativo }), p.ativo ? "Plano ocultado!" : "Plano visível!")} style={pequeno}>{p.ativo ? "Ocultar" : "Mostrar"}</button>
                            <button type="button" disabled={busy} onClick={() => apagarPlano(p)} style={{ ...pequeno, color: C.red }}>Apagar</button>
                        </div>
                    </li>
                ))}
                {!planos.length ? <li style={{ fontSize: 14, color: C.muted }}>Nenhum plano ainda.</li> : null}
            </ul>
            <p style={{ margin: 0, fontSize: 12, color: C.soft, lineHeight: 1.5 }}>Mensal e anual: a InfinitePay não faz cobrança automática; a renovação será feita com um novo link a cada período.</p>
        </section>

        <section aria-label="Pedidos" style={card}>
            <div style={kicker}>Pedidos</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[["todos", "Todos"], ["pago", "Pagos"], ["pendente", "Aguardando"], ["cancelado", "Cancelados"]].map(([v, t]) => (
                    <button key={v} type="button" onClick={() => setFiltro(v)} style={{ ...pequeno, background: filtro === v ? C.green : C.white, color: filtro === v ? C.white : C.green, borderColor: filtro === v ? C.green : C.lime }}>{t}</button>
                ))}
            </div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, ...stack(10) }}>
                {lista.map((o) => (
                    <li key={o.id} style={{ border: "2px solid " + C.lime, borderRadius: 16, padding: 14, ...stack(6) }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                            <span style={{ fontWeight: 700, color: C.ink }}>{o.nome}</span>
                            <span style={{ fontSize: 12, fontWeight: 700, color: C.white, background: corSt(o.status), borderRadius: 999, padding: "3px 10px" }}>{nomeSt(o.status)}</span>
                        </div>
                        <span style={{ fontSize: 13, color: C.muted, wordBreak: "break-word" }}>{o.email}{o.whatsapp ? " · " + o.whatsapp : ""}</span>
                        <span style={{ fontSize: 13, color: C.muted }}>{o.plano_nome} · {reais(o.valor_centavos)} · {periodoNome(o.periodo)}{o.capture_method ? " · " + metodoTxt(o.capture_method) : ""}</span>
                        <span style={{ fontSize: 12, color: C.soft }}>Pedido em {new Date(o.criado_em).toLocaleString("pt-BR")}{o.pago_em ? " · pago em " + new Date(o.pago_em).toLocaleString("pt-BR") : ""}{o.status === "pago" ? (o.acesso_criado ? " · senha criada" : " · ainda não criou a senha") : ""}</span>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            {o.receipt_url ? <a href={o.receipt_url} target="_blank" rel="noopener noreferrer" style={{ ...pequeno, textDecoration: "none" }}>Comprovante</a> : null}
                            {o.status === "pendente" && o.checkout_url ? <button type="button" onClick={() => copiar(o.checkout_url)} style={pequeno}>Copiar link de pagamento</button> : null}
                            {o.status === "pendente" ? <button type="button" disabled={busy} onClick={() => cancelarPedido(o)} style={pequeno}>Cancelar</button> : null}
                            <button type="button" disabled={busy} onClick={() => apagarPedido(o)} style={{ ...pequeno, color: C.red }}>Apagar</button>
                        </div>
                    </li>
                ))}
                {!lista.length ? <li style={{ fontSize: 14, color: C.muted }}>Nenhum pedido aqui ainda.</li> : null}
            </ul>
        </section>
    </>)
}

// ================== COMUNIDADE (em breve) ==================
function Comunidade({ staff }: { staff?: boolean }) {
    return (
        <section aria-label="Comunidade" style={{ ...card, alignItems: "center", textAlign: "center", padding: 32, gap: 12 }}>
            <span aria-hidden="true" style={{ width: 72, height: 72, borderRadius: 999, background: C.lime, color: C.deep, display: "flex", alignItems: "center", justifyContent: "center" }}><Icone nome="comunidade" size={36} /></span>
            <div style={kicker}>Em breve</div>
            <span style={{ fontFamily: DISPLAY, fontSize: 30, color: C.green, textTransform: "uppercase", lineHeight: 1.1 }}>Comunidade Faunáticos</span>
            <p style={{ margin: 0, fontSize: 15, color: C.muted, lineHeight: 1.6, maxWidth: 420 }}>{staff ? "Aqui você vai acompanhar e responder a comunidade de tutores. Estamos preparando este espaço." : "Um espaço para trocar experiências com outros tutores, tirar dúvidas e compartilhar a evolução do seu cão. Estamos preparando tudo com carinho!"}</p>
        </section>
    )
}

// ================== TELA: PAINEL ==================
type Lib = { email: string; nome: string; papel: string; ativo: boolean; criado_em: string; trocar_senha: boolean; cadastrado_por?: string; apelido?: string }
type CaoAll = { id: string; nome: string; dono_email: string; foto_url?: string }

function TelaPainel() {
    const g = useGuard(true)
    const [libs, setLibs] = React.useState<Lib[]>([])
    const [caes, setCaes] = React.useState<CaoAll[]>([])
    const [prog, setProg] = React.useState<Prog[]>([])
    const [treinos, setTreinos] = React.useState<Treino[]>([])
    const [exs, setExs] = React.useState<Exe[]>([])
    const [loaded, setLoaded] = React.useState(false)
    const [form, setForm] = React.useState<null | { orig: string | null; email: string; nome: string; papel: string }>(null)
    const formChave = form ? (form.orig || "__novo__") : ""
    React.useEffect(() => {
        if (!formChave || typeof document === "undefined") return
        const t = window.setTimeout(() => { const el = document.getElementById("form-acesso"); if (el) el.scrollIntoView({ behavior: "smooth", block: "center" }) }, 50)
        return () => window.clearTimeout(t)
    }, [formChave])
    const [toast, setToast] = React.useState("")
    const [busy, setBusy] = React.useState(false)
    const [filtro, setFiltro] = React.useState("")
    const [cred, setCred] = React.useState<null | { nome: string; email: string; senha: string; nova: boolean }>(null)
    const [tabP, setTabP] = React.useState("evolucao")
    const [acessos, setAcessos] = React.useState<Record<string, string | null> | null>(null)
    const adm = g.papel === "adm"

    const load = React.useCallback(async () => {
        try {
            const [l, c, p, t, e] = await Promise.all([
                db("GET", "liberados?select=*&order=criado_em.desc"),
                db("GET", "caes?select=id,nome,dono_email,foto_url&order=criado_em.asc"),
                db("GET", "progresso?select=*"),
                db("GET", "treinos?select=*&order=data.desc"),
                db("GET", "exercicios?select=id,titulo,minutos,ordem,instrucoes,comando&order=ordem.asc"),
            ])
            setLibs(l || []); setCaes(c || []); setProg(p || []); setTreinos(t || []); setExs(e || [])
            try { const ua = await db("POST", "rpc/ultimos_acessos", {}); const m: Record<string, string | null> = {}; (ua || []).forEach((r: any) => { m[String(r.email || "").toLowerCase()] = r.ultimo_acesso || null }); setAcessos(m) } catch (e2: any) { try { console.warn("ultimos_acessos:", e2 && e2.message) } catch (e3) {} setAcessos(null) }
        } catch (err: any) { if (err.message === "SEM_SESSAO") go("/entrar"); else setToast(err.message) }
        setLoaded(true)
    }, [])
    React.useEffect(() => { if (g.ready && g.papel) load() }, [g.ready, g.papel, load])
    React.useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(""), 4000); return () => window.clearTimeout(t) }, [toast])

    const act = async (fn: () => Promise<any>, okMsg?: string) => { setBusy(true); try { await fn(); await load(); if (okMsg) setToast(okMsg) } catch (err: any) { setToast(err.message) } setBusy(false) }
    const site = typeof window !== "undefined" ? window.location.origin : ""
    const mensagem = (c: { nome: string; email: string; senha: string; nova: boolean }) => "Oi" + (c.nome ? ", " + c.nome.split(" ")[0] : "") + "! " + (c.nova ? "Sua nova senha da área do aluno da Faunáticos 🐾" : "Seu acesso à área do aluno da Faunáticos está liberado 🐾") + "\n\nEntre em: " + site + "/entrar\nE-mail: " + c.email + "\nSenha: " + c.senha + "\n\nNo primeiro acesso você cria uma senha só sua (e pode trocar o e-mail, se quiser).\nQualquer dúvida, me chama!"
    const copiar = async (txt: string) => {
        try { await navigator.clipboard.writeText(txt); setToast("Mensagem copiada! Cole no WhatsApp do aluno.") }
        catch (e) { window.prompt("Copie a mensagem:", txt) }
    }
    const salvar = () => {
        if (!form) return
        const email = form.email.trim().toLowerCase()
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setToast("Confira o e-mail."); return }
        const f = form
        act(async () => {
            if (f.orig) { await db("PATCH", "liberados?email=eq." + enc(f.orig), { nome: f.nome.trim(), papel: adm ? f.papel : "aluno" }); setForm(null); return }
            const senha = await db("POST", "rpc/criar_acesso", { p_email: email, p_nome: f.nome.trim(), p_papel: adm ? f.papel : "aluno" })
            setForm(null)
            setCred({ nome: f.nome.trim(), email, senha: String(senha), nova: false }); verCred()
        }, f.orig ? "Dados atualizados." : "Acesso criado! Envie o e-mail e a senha para o aluno.")
    }
    const gerarSenha = (l: Lib) => {
        if (!window.confirm("Gerar uma nova senha para " + l.email + "? A senha atual deixa de funcionar.")) return
        act(async () => { const senha = await db("POST", "rpc/nova_senha", { p_email: l.email }); setForm(null); setCred({ nome: l.nome, email: l.email, senha: String(senha), nova: true }); verCred() }, "Nova senha gerada! Envie para o aluno.")
    }
    const toggleAtivo = (l: Lib) => act(() => db("PATCH", "liberados?email=eq." + enc(l.email), { ativo: !l.ativo }), l.ativo ? "Acesso desativado." : "Acesso reativado.")
    const apagar = (l: Lib) => { if (window.confirm("Remover " + l.email + "? O login, os cães e os treinos dessa pessoa serão apagados. Para só bloquear, use Desativar.")) act(() => db("POST", "rpc/remover_acesso", { p_email: l.email }), "Acesso removido.") }

    if (!g.ready) return <Loading />
    if (!g.papel) return <div style={{ ...card, fontFamily: BODY }}><Msg kind="erro">{g.erro || "Sem acesso."}</Msg></div>
    if (!loaded) return <Loading text="Carregando painel…" />

    const lista = libs.filter((l) => !filtro || (l.email + " " + l.nome).toLowerCase().indexOf(filtro.toLowerCase()) >= 0)
    const papelNome = (p: string) => p === "adm" ? "Administradora" : p === "adestrador" ? "Adestrador" : "Aluno"
    const alunosAtivos = libs.filter((l) => l.papel === "aluno" && l.ativo).length
    const semana = Date.now() - 7 * 86400000
    const treinosSemana = treinos.filter((t) => new Date(t.data).getTime() >= semana).length

    const TIT_P: Record<string, string> = { vendas: "Vendas", evolucao: "Painel", alunos: "Alunos", conteudo: "Conteúdo", comunidade: "Comunidade", menu: "Menu", conta: "Minha conta", instalar: "Tela inicial", suporte: "Suporte" }
    return (
        <AppShell nome={nomeExibicao(g)} foto={g.foto || ""} titulo={TIT_P[tabP] || "Painel"} sub="Painel do adestrador" tabs={TABS_PAINEL} tab={tabP} ativa={tabP === "conta" || tabP === "instalar" || tabP === "vendas" ? "menu" : tabP} onTab={setTabP} onAvatar={() => setTabP("conta")} onSuporte={() => setTabP("suporte")}>
            {toast ? <Msg kind={toast.indexOf("!") >= 0 || toast.indexOf("atualiz") >= 0 || toast.indexOf("removido") >= 0 || toast.indexOf("desativ") >= 0 || toast.indexOf("reativ") >= 0 || toast.indexOf("Envie") >= 0 ? "ok" : "erro"}>{toast}</Msg> : null}
            {tabP === "evolucao" ? (<>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                {[["Alunos ativos", String(alunosAtivos)], ["Cães cadastrados", String(caes.length)], ["Treinos nos últimos 7 dias", String(treinosSemana)]].map(([k, v]) => (
                    <div key={k} style={{ flex: "1 1 180px", background: C.white, border: "2px solid " + C.lime, borderRadius: 18, padding: "14px 18px" }}><div style={kicker}>{k}</div><div style={{ fontFamily: DISPLAY, fontSize: 32, lineHeight: 1.15, color: C.green }}>{v}</div></div>
                ))}
            </div>
            <section aria-label="Evolução dos alunos" style={card}>
                <div style={stack(6)}><div style={kicker}>Acompanhamento</div><h2 style={h2}>Evolução dos cães</h2></div>
                {caes.length ? (
                    <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 560 }}>
                            <thead><tr style={{ textAlign: "left", color: C.blue }}>{["Cão", "Tutor", "Fases", "Treinos", "Tempo total", "Último treino"].map((h) => <th key={h} style={{ padding: "8px 10px", borderBottom: "2px solid " + C.lime, fontSize: 12, textTransform: "uppercase", letterSpacing: "0.04em" }}>{h}</th>)}</tr></thead>
                            <tbody>
                                {caes.map((c) => {
                                    const tt = treinos.filter((t) => t.cao_id === c.id)
                                    const tutor = libs.find((l) => l.email === c.dono_email)
                                    return (
                                        <tr key={c.id}>
                                            <td style={{ padding: "8px 10px", borderBottom: "1px solid " + C.line, fontWeight: 700, color: C.green }}><span style={{ display: "flex", alignItems: "center", gap: 10 }}><CaoFoto cao={c} uid="" size={40} />{c.nome}</span></td>
                                            <td style={{ padding: "10px", borderBottom: "1px solid " + C.line }}>{tutor && tutor.nome ? tutor.nome : c.dono_email}</td>
                                            <td style={{ padding: "10px", borderBottom: "1px solid " + C.line, fontVariantNumeric: "tabular-nums" }}>{exs.filter((e) => prog.some((p) => p.cao_id === c.id && p.exercicio_id === e.id && p.concluido)).length}/{exs.length}</td>
                                            <td style={{ padding: "10px", borderBottom: "1px solid " + C.line, fontVariantNumeric: "tabular-nums" }}>{tt.length}</td>
                                            <td style={{ padding: "10px", borderBottom: "1px solid " + C.line }}>{tt.length ? fmtDur(tt.reduce((a, t) => a + t.segundos, 0)) : "—"}</td>
                                            <td style={{ padding: "10px", borderBottom: "1px solid " + C.line }}>{tt.length ? fmtDate(tt[0].data) : "—"}</td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                ) : <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Nenhum cão cadastrado pelos alunos ainda.</p>}
            </section>
            </>) : null}
            {tabP === "alunos" ? (
            <section aria-label="Acessos" style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
                    <div style={stack(6)}><div style={kicker}>Quem pode entrar</div><h2 style={h2}>Acessos</h2></div>
                    {!form ? <button type="button" onClick={() => { setCred(null); setForm({ orig: null, email: "", nome: "", papel: "aluno" }) }} style={btn(C.orange, C.deep)}>+ Novo aluno</button> : null}
                </div>
                <p style={{ margin: 0, fontSize: 14, color: C.muted, lineHeight: 1.6 }}>Cadastre o e-mail de quem pagou e a plataforma gera uma senha. Envie o e-mail e a senha pelo WhatsApp: no primeiro login o aluno cria a própria senha. Se ele esquecer, use <strong>Gerar nova senha</strong>.</p>
                {cred ? (
                    <div id="cred-card" role="dialog" aria-modal="true" aria-label="Senha gerada" style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)", zIndex: 9999, width: "min(520px, calc(100vw - 32px))", maxHeight: "90vh", overflow: "auto", boxSizing: "border-box", background: C.cream, border: "3px solid " + C.orange, borderRadius: 22, padding: 24, boxShadow: "0 0 0 100vmax rgba(10, 30, 15, 0.6)", ...stack(12) }}>
                        <span style={{ fontWeight: 700, color: C.green }}>{cred.nova ? "Nova senha gerada" : "Acesso criado"} para {cred.nome || cred.email}</span>
                        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", fontSize: 15 }}>
                            <span style={{ color: C.soft }}>Link</span><strong style={{ wordBreak: "break-all" }}>{site}/entrar</strong>
                            <span style={{ color: C.soft }}>E-mail</span><strong style={{ wordBreak: "break-all" }}>{cred.email}</strong>
                            <span style={{ color: C.soft }}>Senha</span><strong style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 17, letterSpacing: "0.04em" }}>{cred.senha}</strong>
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <a href={"https://api.whatsapp.com/send?text=" + enc(mensagem(cred))} target="_blank" rel="noopener noreferrer" style={{ ...btn("#1E8A4C", C.white), ...BTN_SOLTO, width: "auto", textDecoration: "none", textAlign: "center", display: "inline-block" }}>Compartilhar no WhatsApp</a>
                            <button type="button" autoFocus onClick={() => copiar(mensagem(cred))} style={{ ...btn(C.orange, C.deep), ...BTN_SOLTO, width: "auto" }}>Copiar mensagem</button>
                            <button type="button" onClick={() => setCred(null)} style={btn("transparent", C.green, C.lime)}>Fechar</button>
                        </div>
                        <span style={{ fontSize: 12, color: C.soft }}>Essa senha só aparece agora. Se perder, gere outra.</span>
                    </div>
                ) : null}
                {form ? (
                    <form id="form-acesso" onSubmit={(e) => { e.preventDefault(); salvar() }} style={{ ...card, border: "2px solid " + C.orange, padding: 18, scrollMarginTop: 90 }}>
                        <span style={{ fontWeight: 700, color: C.green }}>{form.orig ? "Editar acesso" : "Novo acesso (a senha é gerada automaticamente)"}</span>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                            <label style={{ ...lbl, flex: "1 1 240px" }}>E-mail<input type="email" required disabled={!!form.orig} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="aluno@email.com" style={{ ...field, opacity: form.orig ? 0.6 : 1 }} /></label>
                            <label style={{ ...lbl, flex: "1 1 200px" }}>Nome<input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Nome do aluno" style={field} /></label>
                            {adm ? <label style={{ ...lbl, flex: "0 1 180px" }}>Papel<select value={form.papel} onChange={(e) => setForm({ ...form, papel: e.target.value })} style={field}><option value="aluno">Aluno</option><option value="adestrador">Adestrador</option><option value="adm">Administradora</option></select></label> : null}
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="submit" disabled={busy} style={btn(C.green, C.white)}>{form.orig ? "Salvar" : "Criar acesso e gerar senha"}</button><button type="button" onClick={() => setForm(null)} style={btn("transparent", C.green, C.lime)}>Cancelar</button></div>
                    </form>
                ) : null}
                <input aria-label="Buscar" placeholder="Buscar por nome ou e-mail" value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ ...field, marginTop: 0 }} />
                <ul style={{ listStyle: "none", margin: 0, padding: 0, ...stack(8) }}>
                    {lista.map((l) => {
                        const podeMexer = adm || l.papel === "aluno"
                        const meusCaes = caes.filter((c) => c.dono_email === l.email)
                        return (
                            <li key={l.email} style={{ border: "1.5px solid " + (l.ativo ? C.line : "#E9C9BE"), background: l.ativo ? C.white : "#FBF1EE", borderRadius: 16, padding: "12px 14px", ...stack(10) }}>
                                <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                                    <div style={{ flex: "1 1 220px", minWidth: 0, ...stack(2) }}>
                                        <span style={{ fontWeight: 700, color: C.green }}>{l.nome || "(sem nome)"}</span>
                                        <span style={{ fontSize: 13, color: C.soft, wordBreak: "break-all" }}>{l.email}</span>
                                        <span style={{ fontSize: 12, color: C.soft }}>Cadastrado em {l.criado_em ? new Date(l.criado_em).toLocaleDateString("pt-BR") : "—"}{(() => { const q = l.cadastrado_por ? libs.find((x) => x.email === l.cadastrado_por) : null; const quem = q ? ((q.apelido || "").trim() || primeiroNome(q.nome) || q.email) + (q.papel === "adm" ? " (administradora)" : q.papel === "adestrador" ? " (adestrador)" : "") : l.cadastrado_por || ""; return l.cadastrado_por === "checkout" ? " via pagamento online" : quem ? " por " + quem : "" })()}</span>
                                        {acessos ? <span style={{ fontSize: 12, color: C.soft }}>{acessos[l.email.toLowerCase()] ? "Último acesso: " + new Date(acessos[l.email.toLowerCase()] as string).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Ainda não acessou"}</span> : null}
                                    </div>
                                    <span style={{ fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: l.papel === "aluno" ? C.cream : C.blue, color: l.papel === "aluno" ? C.muted : C.white }}>{papelNome(l.papel)}</span>
                                    {l.ativo && l.trocar_senha ? <span style={{ fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: C.orange, color: C.deep }}>Aguardando 1º acesso</span> : null}
                                    <span style={{ fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: l.ativo ? C.green : C.red, color: C.white }}>{l.ativo ? "Ativo" : "Desativado"}</span>
                                </div>
                                {meusCaes.length ? <span style={{ fontSize: 13, color: C.muted }}>Cães: {meusCaes.map((c) => c.nome + " (" + exs.filter((e) => prog.some((p) => p.cao_id === c.id && p.exercicio_id === e.id && p.concluido)).length + "/" + exs.length + " fases, " + treinos.filter((t) => t.cao_id === c.id).length + " treinos)").join(" · ")}</span> : null}
                                {podeMexer ? (
                                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                        {g.sess && l.email !== g.sess.email ? <button type="button" onClick={() => gerarSenha(l)} style={small}>Gerar nova senha</button> : null}
                                        <button type="button" onClick={() => setForm({ orig: l.email, email: l.email, nome: l.nome, papel: l.papel })} style={small}>Editar</button>
                                        {g.sess && l.email !== g.sess.email ? <button type="button" onClick={() => toggleAtivo(l)} style={small}>{l.ativo ? "Desativar" : "Reativar"}</button> : null}
                                        {g.sess && l.email !== g.sess.email ? <button type="button" onClick={() => apagar(l)} style={{ ...small, color: C.red }}>Remover</button> : null}
                                    </div>
                                ) : null}
                            </li>
                        )
                    })}
                    {!lista.length ? <li style={{ fontSize: 14, color: C.muted }}>Nenhum acesso encontrado.</li> : null}
                </ul>
            </section>
            ) : null}
            {tabP === "conteudo" ? (
                <section aria-label="Conteúdo" style={card}>
                    <div style={kicker}>Aulas, exercícios, eventos e boas-vindas</div>
                    <span style={{ fontSize: 20, fontWeight: 700, color: C.green }}>Editar o conteúdo dos alunos</span>
                    <p style={{ margin: 0, fontSize: 15, color: C.muted, lineHeight: 1.6 }}>O conteúdo é editado direto na área do aluno, vendo exatamente o que o aluno vê. Toque abaixo para abrir já no modo edição.</p>
                    <a href="/area-do-aluno?editar=1" style={{ ...btn(C.orange, C.deep), textDecoration: "none", textAlign: "center", display: "block" }}>Abrir área do aluno em modo edição</a>
                </section>
            ) : null}
            {tabP === "comunidade" ? <Comunidade staff /> : null}
            {tabP === "menu" ? (<>
                <MenuLista itens={[
                    { icon: "pessoa", label: "Minha conta", desc: "Foto, e-mail e senha", onClick: () => setTabP("conta") },
                    { icon: "casa", label: "Ver a área do aluno", desc: "Como o aluno vê", href: "/area-do-aluno" },
                    { icon: "calendario", label: "Eventos", desc: "Criar e editar a agenda", href: "/area-do-aluno?editar=1&aba=eventos" },
                    { icon: "suporte", label: "Suporte", desc: "WhatsApp de atendimento e dúvidas", onClick: () => setTabP("suporte") },
                    { icon: "celular", label: "Adicionar à tela inicial", desc: "Abrir como app", onClick: () => setTabP("instalar") },
                    { icon: "escudo", label: "Política de privacidade", desc: "Como cuidamos dos seus dados", href: "/privacidade" },
                    { icon: "sair", label: "Sair", onClick: sair, perigo: true },
                ]} />
                <p style={{ margin: "6px 0 0", textAlign: "center", fontSize: 12, color: C.soft, lineHeight: 1.7 }}>© {new Date().getFullYear()} Faunáticos. Todos os direitos reservados.<br />Desenvolvido por <a href="https://www.linkedin.com/in/cristianemartinsjeronimo/" target="_blank" rel="noopener noreferrer" style={{ color: C.green, fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>Cristiane Martins</a></p>
            </>) : null}
            {tabP === "conta" ? (<>
                <VoltarMenu onClick={() => setTabP("menu")} />
                <FotoPerfil uid={g.sess ? g.sess.uid : ""} foto={g.foto || ""} nome={nomeExibicao(g)} onChange={g.setFoto} />
                <ApelidoEditor atual={g.apelido || ""} padrao={nomePadrao(g)} onChange={g.setApelido} />
                <MinhaConta email={g.sess ? g.sess.email : ""} onClose={() => setTabP("menu")} />
            </>) : null}
            {tabP === "suporte" ? <Suporte staff nome={nomeExibicao(g)} cao="" /> : null}
            {tabP === "instalar" ? (<>
                <VoltarMenu onClick={() => setTabP("menu")} />
                <InstalarApp />
            </>) : null}
        </AppShell>
    )
}

interface Props { tela: "entrar" | "area" | "painel" | "matricula"; style?: React.CSSProperties }

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 */
export default function PortalFaunaticos(props: Props) {
    const { tela = "entrar", style } = props
    const canvas = RenderTarget.current() === RenderTarget.canvas || RenderTarget.current() === RenderTarget.thumbnail
    if (canvas) {
        return (
            <div style={{ ...style, ...card, width: "100%", boxSizing: "border-box", fontFamily: BODY, alignItems: "center", textAlign: "center", padding: 40 }}>
                <div style={kicker}>Componente funcional</div>
                <div style={{ fontFamily: DISPLAY, fontSize: 32, color: C.green, textTransform: "uppercase" }}>{tela === "matricula" ? "Matrícula" : tela === "entrar" ? "Tela de login" : tela === "area" ? "Área do aluno" : "Painel do adestrador"}</div>
                <p style={{ margin: 0, color: C.muted }}>O conteúdo aparece no site publicado ou no modo de pré-visualização.</p>
            </div>
        )
    }
    return <div style={{ ...style, width: "100%" }}>{tela === "matricula" ? <TelaMatricula /> : tela === "entrar" ? <TelaEntrar /> : tela === "area" ? <TelaArea /> : <TelaPainel />}</div>
}

addPropertyControls(PortalFaunaticos, {
    tela: { type: ControlType.Enum, title: "Tela", options: ["entrar", "area", "painel", "matricula"], optionTitles: ["Login", "Área do aluno", "Painel", "Matrícula"], defaultValue: "entrar" },
})
