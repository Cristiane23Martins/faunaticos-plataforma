// Faunáticos · pagamentos (InfinitePay) — matrícula, confirmação e criação do login
const SB = Deno.env.get("SUPABASE_URL")!
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
const SITE = "https://faunaticos.framer.website"

const origemOk = (o: string) => o === SITE || o.endsWith(".framer.website") || o.endsWith(".framer.app") || o.endsWith(".framercanvas.com")
const cors = (o: string) => ({
  "Access-Control-Allow-Origin": o && origemOk(o) ? o : SITE,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
})
const json = (b: unknown, s: number, h: Record<string, string>) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...h, "Content-Type": "application/json" } })

async function rest(method: string, path: string, body?: unknown, prefer?: string) {
  const headers: Record<string, string> = { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" }
  if (prefer) headers.Prefer = prefer
  const r = await fetch(`${SB}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const t = await r.text()
  let j: any = null
  try { j = t ? JSON.parse(t) : null } catch (_) { /* texto */ }
  if (!r.ok) throw new Error((j && (j.message || j.msg)) || t || `erro ${r.status}`)
  return j
}
const enc = encodeURIComponent

async function config() {
  const c = await rest("GET", "pagamento_config?id=eq.1&select=infinite_handle,ativo")
  return c && c[0] ? c[0] : { infinite_handle: "", ativo: false }
}

async function existeLogin(email: string): Promise<boolean> {
  const r = await rest("POST", "rpc/existe_login", { p_email: email })
  return r === true
}

// confere com a InfinitePay se o pedido foi pago; se sim, marca e libera o acesso
async function confirmar(p: any, transaction_nsu?: string, slug?: string) {
  if (p.status === "pago") return p
  const tnsu = transaction_nsu || p.transaction_nsu
  const sl = slug || p.invoice_slug
  if (!tnsu || !sl) return p
  const cfg = await config()
  if (!cfg.infinite_handle) return p
  const r = await fetch("https://api.checkout.infinitepay.io/payment_check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ handle: cfg.infinite_handle, order_nsu: p.id, transaction_nsu: tnsu, slug: sl }),
  })
  const j: any = await r.json().catch(() => null)
  if (!j || !j.success || !j.paid || (j.amount || 0) < p.valor_centavos) {
    if (tnsu !== p.transaction_nsu || sl !== p.invoice_slug) await rest("PATCH", `pedidos?id=eq.${p.id}`, { transaction_nsu: tnsu, invoice_slug: sl })
    return { ...p, transaction_nsu: tnsu, invoice_slug: sl }
  }
  const upd = await rest("PATCH", `pedidos?id=eq.${p.id}`, {
    status: "pago", pago_em: new Date().toISOString(), transaction_nsu: tnsu, invoice_slug: sl, capture_method: j.capture_method || "",
  }, "return=representation")
  const novo = upd[0]
  const lib = await rest("GET", `liberados?email=eq.${enc(novo.email)}&select=email,ativo`)
  if (lib && lib[0]) {
    if (!lib[0].ativo) await rest("PATCH", `liberados?email=eq.${enc(novo.email)}`, { ativo: true })
  } else {
    await rest("POST", "liberados", { email: novo.email, nome: novo.nome, papel: "aluno", ativo: true, trocar_senha: false, cadastrado_por: "checkout" })
  }
  return novo
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || ""
  const h = cors(origin)
  if (req.method === "OPTIONS") return new Response("ok", { headers: h })
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405, h)
  let b: any = {}
  try { b = await req.json() } catch (_) { b = {} }

  try {
    // 1) aviso automático da InfinitePay (webhook): sempre conferido com a própria InfinitePay
    if (!b.acao && b.order_nsu && (b.invoice_slug || b.transaction_nsu)) {
      const ps = await rest("GET", `pedidos?id=eq.${enc(String(b.order_nsu))}&select=*`)
      if (ps && ps[0]) {
        const p0 = ps[0]
        if (b.receipt_url) await rest("PATCH", `pedidos?id=eq.${p0.id}`, { receipt_url: String(b.receipt_url).slice(0, 500) })
        await confirmar(p0, b.transaction_nsu, b.invoice_slug)
      }
      return json({ ok: true }, 200, h)
    }

    // 2) criar matrícula e link de pagamento
    if (b.acao === "criar") {
      const cfg = await config()
      if (!cfg.ativo || !cfg.infinite_handle) return json({ erro: "As matrículas online ainda não estão abertas. Fale com o adestrador pelo WhatsApp." }, 400, h)
      const nome = String(b.nome || "").trim().slice(0, 80)
      const email = String(b.email || "").trim().toLowerCase().slice(0, 120)
      const whatsapp = String(b.whatsapp || "").replace(/\D/g, "").slice(0, 13)
      if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ erro: "Confira o seu nome e e-mail." }, 400, h)
      const pl = await rest("GET", `planos?id=eq.${enc(String(b.plano_id || ""))}&ativo=eq.true&select=*`)
      if (!pl || !pl[0]) return json({ erro: "Esse plano não está disponível." }, 400, h)
      const plano = pl[0]
      const ins = await rest("POST", "pedidos", {
        plano_id: plano.id, plano_nome: plano.nome, periodo: plano.periodo, valor_centavos: plano.preco_centavos, nome, email, whatsapp,
      }, "return=representation")
      const p = ins[0]
      const site = origin && origemOk(origin) && !origin.endsWith(".framercanvas.com") ? origin : SITE
      const corpo: any = {
        handle: cfg.infinite_handle,
        items: [{ quantity: 1, price: plano.preco_centavos, description: `Faunáticos · ${plano.nome}` }],
        order_nsu: p.id,
        redirect_url: `${site}/matricula?pedido=${p.id}&t=${p.token}`,
        webhook_url: `${SB}/functions/v1/pagamentos`,
        customer: { name: nome, email },
      }
      if (whatsapp.length >= 10) corpo.customer.phone_number = "+" + (whatsapp.length <= 11 ? "55" + whatsapp : whatsapp)
      const r = await fetch("https://api.checkout.infinitepay.io/links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) })
      const t = await r.text()
      let j: any = null
      try { j = JSON.parse(t) } catch (_) { /* texto */ }
      const url = j && (j.url || j.link || j.checkout_url || j.payment_url || (j.data && (j.data.url || j.data.link)))
      if (!r.ok || !url) {
        await rest("PATCH", `pedidos?id=eq.${p.id}`, { status: "cancelado" })
        return json({ erro: "Não consegui abrir o pagamento agora. Tente de novo em instantes.", detalhe: t.slice(0, 300) }, 502, h)
      }
      await rest("PATCH", `pedidos?id=eq.${p.id}`, { checkout_url: String(url).slice(0, 500) })
      return json({ url }, 200, h)
    }

    // 3) volta do pagamento: consultar situação / criar a senha
    if (b.acao === "status" || b.acao === "senha") {
      const ps = await rest("GET", `pedidos?id=eq.${enc(String(b.pedido || ""))}&select=*`)
      const p0 = ps && ps[0]
      if (!p0 || p0.token !== String(b.t || "")) return json({ erro: "Matrícula não encontrada." }, 404, h)
      const p = await confirmar(p0, b.transaction_nsu, b.slug)
      const temLogin = await existeLogin(p.email)
      if (b.acao === "status") return json({ status: p.status, nome: p.nome, email: p.email, plano: p.plano_nome, tem_login: temLogin }, 200, h)
      if (p.status !== "pago") return json({ erro: "O pagamento ainda não foi confirmado." }, 400, h)
      if (temLogin) return json({ erro: "Esse e-mail já tem login. É só entrar com a sua senha.", tem_login: true }, 400, h)
      const senha = String(b.senha || "")
      if (senha.length < 6) return json({ erro: "A senha precisa ter pelo menos 6 caracteres." }, 400, h)
      const cu = await fetch(`${SB}/auth/v1/admin/users`, {
        method: "POST",
        headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email: p.email, password: senha, email_confirm: true, user_metadata: { nome: p.nome } }),
      })
      if (!cu.ok) return json({ erro: "Não consegui criar o seu login. Fale com o adestrador.", detalhe: (await cu.text()).slice(0, 200) }, 400, h)
      await rest("PATCH", `pedidos?id=eq.${p.id}`, { acesso_criado: true })
      await rest("PATCH", `liberados?email=eq.${enc(p.email)}`, { trocar_senha: false })
      return json({ ok: true, email: p.email }, 200, h)
    }

    return json({ erro: "Ação inválida." }, 400, h)
  } catch (e) {
    return json({ erro: "Algo deu errado no servidor. Tente de novo.", detalhe: String((e as Error)?.message || e).slice(0, 200) }, 500, h)
  }
})
