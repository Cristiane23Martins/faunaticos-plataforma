<div align="center">

<img src="docs/img/logo.jpg" alt="Logo Faunáticos" width="160" />

# 🐾 Faunáticos · Plataforma do Aluno

**Plataforma de adestramento online com área do aluno gamificada, painel do adestrador e login seguro.**
Construída do zero com IA, em tempo recorde, e hoje em uso por uma escola de adestramento real.

[![Site no ar](https://img.shields.io/badge/site-no%20ar-0B5E26?style=for-the-badge)](https://faunaticos.framer.website)
![React](https://img.shields.io/badge/React-TypeScript-2A4FA8?style=for-the-badge&logo=react&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)
![Framer](https://img.shields.io/badge/Framer-hospedagem-0055FF?style=for-the-badge&logo=framer&logoColor=white)
![Feito com IA](https://img.shields.io/badge/feito%20com-IA%20%28vibe%20coding%29-F7861F?style=for-the-badge)

🔗 **[faunaticos.framer.website](https://faunaticos.framer.website)**

</div>

---

## 💡 O problema

Um adestrador que dava aulas presenciais ia se mudar para o interior e precisava levar o curso para o online. As opções prontas (como a Hotmart) resolvem a venda, mas não o que mais importava para ele: **acompanhar a evolução de cada cão** e manter o aluno engajado entre uma aula e outra.

## ✅ A solução

Uma plataforma com cara de aplicativo, feita sob medida para o método dele:

- O **aluno** assiste às aulas, treina com cronômetro, marca as fases do treino e vê o cão subir de nível.
- O **adestrador** libera acessos, edita todo o conteúdo sem mexer em código e acompanha a evolução de todos os cães num painel.
- Tudo com **login próprio, dados protegidos por regras no banco** e custo zero de infraestrutura no início.

---

## 📱 Telas

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/img/tela-inicio.jpg" alt="Tela inicial do aluno com e-book, cão e nível" width="240" /><br/><sub><b>Início</b>: e-book de boas-vindas, cão em treino e nível</sub></td>
<td align="center"><img src="docs/img/tela-aulas.jpg" alt="Lista de aulas e trilhas" width="240" /><br/><sub><b>Aulas</b>: trilhas e aulas avulsas, com progresso</sub></td>
<td align="center"><img src="docs/img/tela-aulas-trilha.jpg" alt="Trilha aberta com aulas numeradas" width="240" /><br/><sub><b>Trilha aberta</b>: aulas em sequência</sub></td>
</tr>
</table>
</div>

---

## ✨ Funcionalidades

### Para o aluno
| | |
|---|---|
| 🎓 **Trilhas de aulas** | Aulas em vídeo (YouTube sem rastreio) organizadas em trilhas, com progresso por trilha |
| ⏱️ **Treino com cronômetro** | Meta de tempo por fase, registro de treino com observação e histórico |
| 🏆 **Gamificação** | Pontos por aula assistida, treino registrado e fase concluída; níveis *Filhote → Aprendiz → Parceiro → Faunático* |
| 🐶 **Vários cães por aluno** | A evolução é acompanhada por cão, com foto de cada um |
| 📅 **Eventos** | Aulas ao vivo e encontros presenciais, com botão para adicionar no Google Agenda ou baixar `.ics` |
| 👋 **Boas-vindas** | Pop-up no primeiro acesso com mensagem do adestrador e link para o e-book |
| 💬 **Suporte** | Botão "Travou no treino?" que abre o WhatsApp com a mensagem já escrita |
| 📱 **Instalável** | Pode ser adicionado à tela inicial e abre como app |
| 👤 **Minha conta** | Foto com recorte e zoom, apelido, troca de e-mail e senha |

### Para o adestrador
| | |
|---|---|
| 🔐 **Gestão de acessos** | Cadastra o aluno, a plataforma gera uma senha aleatória e monta a mensagem para enviar no WhatsApp |
| 📊 **Painel de evolução** | Fases, treinos, tempo total e último treino de cada cão |
| ✏️ **Modo edição** | Edita aulas, trilhas, exercícios, eventos e boas-vindas vendo exatamente o que o aluno vê, com arrastar e soltar para reordenar |
| 🗓️ **Google Agenda integrado** | Evento online ganha link do Meet automático e convite por e-mail para os alunos ativos |
| 👥 **Papéis** | Administradora, adestrador e aluno, cada um com permissões diferentes |
| 💳 **Vendas (próxima fase)** | Planos, checkout Pix/cartão via InfinitePay e liberação automática do acesso após o pagamento |

---

## 🏗️ Arquitetura

```mermaid
flowchart LR
    A[Aluno / Adestrador<br/>navegador ou app instalado] -->|HTTPS| F[Framer<br/>site + componente React]
    F -->|Auth REST| SA[Supabase Auth]
    F -->|REST + JWT| DB[(Postgres<br/>RLS em todas as tabelas)]
    F -->|upload| ST[Storage<br/>fotos]
    F -->|POST| EF[Edge Function<br/>pagamentos]
    EF -->|service role| DB
    EF <-->|checkout + webhook| IP[InfinitePay]
    F -->|Apps Script| GA[Google Agenda / Meet]
```

- **Front-end:** um único componente React + TypeScript ([`src/PortalFaunaticos.tsx`](src/PortalFaunaticos.tsx)) publicado no Framer, que troca de tela conforme a página (`entrar`, `area`, `painel`, `matricula`). Fala direto com a API REST do Supabase, sem SDK.
- **Banco:** PostgreSQL no Supabase com **Row Level Security em todas as tabelas** ([`supabase/schema.sql`](supabase/schema.sql)).
- **Back-end serverless:** Edge Function em Deno para o fluxo de pagamento ([`supabase/functions/pagamentos`](supabase/functions/pagamentos/index.ts)).

Mais detalhes em [`docs/arquitetura.md`](docs/arquitetura.md).

---

## 🎨 Identidade visual

<table>
<tr>
<td width="42%" align="center"><img src="docs/img/identidade-visual.jpg" alt="Peça da identidade visual Faunáticos" width="300" /></td>
<td>

A plataforma segue a identidade visual da marca, para o aluno sentir que está no "app da Faunáticos" e não numa ferramenta genérica.

| Cor | Uso |
|---|---|
| ![#0B5E26](https://img.shields.io/badge/%230B5E26-0B5E26?style=flat-square) | Verde principal: topo, títulos, botões de confirmar |
| ![#F7861F](https://img.shields.io/badge/%23F7861F-F7861F?style=flat-square) | Laranja: chamadas para ação e progresso |
| ![#2A4FA8](https://img.shields.io/badge/%232A4FA8-2A4FA8?style=flat-square) | Azul: destaques e eventos online |
| ![#D2DE8E](https://img.shields.io/badge/%23D2DE8E-D2DE8E?style=flat-square) | Verde-limão: bordas e níveis |
| ![#FBF6EA](https://img.shields.io/badge/%23FBF6EA-FBF6EA?style=flat-square) | Creme: fundo |

**Tipografia:** Anton nos títulos e Poppins no texto.

</td>
</tr>
</table>

---

## 🔒 Segurança em destaque

A segurança não fica no front-end: fica no banco.

- **Ninguém cria conta sozinho.** Um *trigger* em `auth.users` bloqueia qualquer cadastro de e-mail que não foi liberado pela equipe.
- **Cada aluno só vê os próprios dados.** Cães, treinos e progresso são filtrados por políticas RLS (`dono = auth.uid()`).
- **O aluno não consegue se promover.** Um *trigger* impede mudar o próprio papel, se reativar ou trocar o e-mail direto na tabela.
- **Senhas geradas no servidor** com `gen_random_bytes` e guardadas com *bcrypt*; aparecem uma única vez para a equipe.
- **Fotos isoladas por pasta.** No Storage, cada pessoa só escreve na pasta com o próprio ID.
- **Pagamento conferido na origem.** O webhook nunca é confiado sozinho: a Edge Function sempre confere o pagamento direto com a InfinitePay antes de liberar o acesso.
- **LGPD:** aceite da Política de Privacidade registrado com data e hora.

---

## 🛠️ Stack

`React` · `TypeScript` · `Framer` · `Supabase (Auth, Postgres, Storage, Edge Functions)` · `PL/pgSQL` · `Deno` · `Google Apps Script` · `InfinitePay API` · `PWA`

---

## 🚀 Como rodar a sua versão

1. Crie um projeto grátis no [Supabase](https://supabase.com) e rode [`supabase/schema.sql`](supabase/schema.sql) no SQL Editor.
2. No fim do arquivo, cadastre o seu e-mail como `adm` (o exemplo está comentado).
3. Em `src/PortalFaunaticos.tsx`, troque `SB` e `KEY` pela URL e pela chave publicável do seu projeto (*Project Settings → API*).
4. No Framer, crie um *Code Component* com esse arquivo e coloque-o nas páginas `/`, `/area-do-aluno` e `/painel`, escolhendo a tela certa em cada uma.
5. (Opcional) Publique a Edge Function `pagamentos` com `supabase functions deploy pagamentos`.

> A chave publicável do Supabase foi feita para ficar no navegador. Quem protege os dados são as políticas RLS, por isso **nunca** use a chave `service_role` no front-end.

---

## 🤖 Como foi construído

Este foi o meu primeiro projeto com *vibe coding*: eu conduzi o produto (jornada do aluno, regras de negócio, priorização com o cliente) e usei IA para escrever e revisar o código.

O que eu trouxe da minha experiência em **CX e produto digital**:
- **Descoberta com o cliente** antes de construir: o foco real era a área do aluno, não a página de vendas.
- **Entrega por partes** (boas-vindas e logins → aulas → exercícios), validando cada etapa com o adestrador.
- **Decisões de custo:** começar no plano grátis do Framer e do Supabase e deixar o suporte no WhatsApp, que o cliente já usava.
- **Linguagem do usuário final** em toda a interface: mensagens de erro em português claro, nada de "erro 401".

---

## 📂 Estrutura

```
.
├── src/
│   └── PortalFaunaticos.tsx      # app completo (login, área do aluno, painel, matrícula)
├── supabase/
│   ├── schema.sql                # tabelas, RLS, funções, triggers e storage
│   └── functions/pagamentos/     # Edge Function do checkout InfinitePay
└── docs/
    ├── arquitetura.md            # fluxos e decisões técnicas
    └── img/                      # logo e identidade visual
```

---

<div align="center">

Desenvolvido por **Cristiane Martins** · Analista de Negócios em CX, Dados e IA
[LinkedIn](https://www.linkedin.com/in/cristianemartinsjeronimo/)

<sub>Faunáticos é marca do cliente. Código publicado para fins de portfólio.</sub>

</div>
