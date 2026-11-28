# Arquitetura e decisões técnicas

## Visão geral

| Camada | Tecnologia | Por quê |
|---|---|---|
| Site e hospedagem | Framer | Publicação instantânea, domínio grátis e edição visual das páginas públicas |
| App | Componente React + TypeScript | Um único arquivo que o Framer compila e serve; sem build próprio |
| Login | Supabase Auth (REST) | E-mail e senha com JWT, sem precisar de servidor |
| Banco | PostgreSQL + Row Level Security | As regras de acesso ficam no banco e valem para qualquer cliente |
| Arquivos | Supabase Storage | Fotos de perfil e dos cães, uma pasta por usuário |
| Pagamento | Edge Function (Deno) + InfinitePay | A chave `service_role` fica só no servidor |
| Agenda | Google Apps Script | Cria o evento, o link do Meet e os convites na conta Google do adestrador |

## Páginas e telas

O componente `PortalFaunaticos` recebe a propriedade `tela` e renderiza uma das telas:

| Página | Tela | Quem acessa |
|---|---|---|
| `/` | `entrar` (login e primeiro acesso) | Todos |
| `/area-do-aluno` | `area` | Aluno ativo (a equipe também vê, com o modo edição) |
| `/painel` | `painel` | Só administradora e adestrador |
| `/matricula` | `matricula` | Público (guardada para a fase de vendas) |
| `/privacidade` | Página estática do Framer | Público |

A guarda de acesso (`useGuard`) confere a sessão, renova o token quando falta menos de 1 minuto para expirar e redireciona conforme o papel.

## Fluxo de acesso (manual, liberado pela equipe)

```mermaid
sequenceDiagram
    participant Ad as Adestrador
    participant P as Painel
    participant DB as Supabase
    participant Al as Aluno
    Ad->>P: + Novo aluno (e-mail, nome)
    P->>DB: rpc/criar_acesso
    DB-->>P: senha aleatória (mostrada 1 vez)
    P-->>Ad: mensagem pronta para o WhatsApp
    Ad->>Al: envia e-mail + senha
    Al->>DB: login (token?grant_type=password)
    DB-->>Al: trocar_senha = true
    Al->>DB: apelido, nova senha, aceite da política
    Al->>Al: entra na área do aluno
```

## Fluxo de pagamento (próxima fase)

```mermaid
sequenceDiagram
    participant Al as Aluno
    participant M as /matricula
    participant EF as Edge Function
    participant IP as InfinitePay
    participant DB as Supabase
    Al->>M: escolhe plano e preenche dados
    M->>EF: acao = criar
    EF->>DB: cria pedido (pendente)
    EF->>IP: cria link de checkout
    EF-->>M: URL do checkout
    Al->>IP: paga com Pix ou cartão
    IP->>EF: webhook
    EF->>IP: payment_check (confere na origem)
    EF->>DB: pedido = pago, libera o e-mail
    Al->>M: volta, cria a senha e entra
```

## Gamificação

| Ação | Pontos |
|---|---|
| Aula assistida | +10 |
| Treino registrado (até 3 por dia) | +5 |
| Fase concluída | +30 |

Níveis: **Filhote** (0) → **Aprendiz** (100) → **Parceiro** (300) → **Faunático** (600). O limite de treinos por dia evita que o aluno "farme" pontos registrando treinos vazios.

## Decisões e trade-offs

- **REST direto em vez do SDK do Supabase:** o componente do Framer roda num ambiente sem `npm install`; chamar a API com `fetch` deixou o código autocontido.
- **Senha gerada pela equipe em vez de convite por e-mail:** o site não envia e-mails próprios (evita configurar SMTP) e o adestrador já falava com os alunos pelo WhatsApp.
- **Tabelas de configuração com uma linha (`id = 1`):** suporte, boas-vindas, agenda e pagamento são editáveis pelo painel sem tela de administração separada.
- **Plano grátis:** o Supabase pausa o projeto após cerca de 7 dias sem uso e o Framer mostra o selo "Made in Framer". Os dois somem com os planos pagos.
