import type { Profile, UserRole } from '@/types';

export type TutorialCategory =
  | 'GERAL'
  | 'ATENDIMENTO'
  | 'BANCADA'
  | 'FINANCEIRO'
  | 'CONFIGURACAO';

export interface TutorialStep {
  id: string;
  title: string;
  description: string;
  tip?: string;
  selector?: string;
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'center';
  imageUrl?: string;
  imageCaption?: string;
}

export interface TutorialGuide {
  id: string;
  title: string;
  shortDescription: string;
  category: TutorialCategory;
  estimatedMinutes: number;
  routePrefixes: string[];
  targetRoute: string;
  targetRoles?: UserRole[];
  /** Basta o usuário possuir pelo menos uma das permissões listadas (ou ser Admin/Super Admin). */
  requiredPermissions?: string[];
  steps: TutorialStep[];
}

const STORAGE_KEY_PREFIX = 'agilos_completed_tutorials_v1_';

/**
 * Aceita somente rotas internas começando com `/` (exceto `//`) ou URLs `https://`.
 * Rejeita `javascript:`, `data:`, `vbscript:` e outros esquemas potencialmente inseguros.
 */
export function sanitizeSafeUrl(rawUrl?: string | null): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('\n') || trimmed.includes('\r')) {
      return null;
    }
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const TUTORIAL_CATALOG: TutorialGuide[] = [
  {
    id: 'primeiros-passos-navegacao',
    title: 'Navegação Rápida, Busca Global e Atalhos',
    shortDescription: 'Encontre qualquer OS em segundos, acompanhe a sincronização e abra o menu de ajuda quando precisar.',
    category: 'GERAL',
    estimatedMinutes: 1,
    routePrefixes: ['/dashboard', '*'],
    targetRoute: '*',
    steps: [
      {
        id: 'nav-sidebar',
        title: 'Menu lateral por função',
        description: 'No menu à esquerda ficam apenas os módulos liberados para o seu cargo. Você também pode recolher o menu para ganhar espaço na tela.',
        tip: 'Atalho padrão: Ctrl + B alterna entre menu expandido, compacto ou oculto.',
        selector: '[data-tour="sidebar-nav"]',
        placement: 'right'
      },
      {
        id: 'nav-search',
        title: 'Busca Global instantânea',
        description: 'Digite número da OS, nome do cliente, telefone ou identificador interno aqui para ir direto ao atendimento sem trocar de tela primeiro.',
        selector: '[data-tour="header-search"]',
        placement: 'bottom'
      },
      {
        id: 'nav-sync',
        title: 'Indicador de Nuvem & Hub Local',
        description: 'Mostra se o computador está conectado à nuvem e ao Hub Local LAN. Se a internet cair, suas alterações continuam salvas e sobem automaticamente ao voltar.',
        selector: '[data-tour="header-sync"]',
        placement: 'bottom'
      },
      {
        id: 'nav-new-os',
        title: 'Botão rápido de Nova OS',
        description: 'Sempre que o seu usuário tiver permissão de balcão, este botão permite abrir uma nova Entrada / OS de qualquer tela.',
        selector: '[data-tour="header-new-os"]',
        placement: 'bottom'
      },
      {
        id: 'nav-help',
        title: 'Central de Tutoriais sempre à mão',
        description: 'Clique neste botão de Ajuda (?) em qualquer página para ver os guias específicos da tela atual e iniciar o passo a passo guiado.',
        selector: '[data-tour="header-help"]',
        placement: 'bottom'
      }
    ]
  },
  {
    id: 'abrir-nova-os',
    title: 'Como Abrir uma Nova Entrada / OS',
    shortDescription: 'Selecione o cliente, adicione os equipamentos ou cartuchos e gere a comanda com QR Code.',
    category: 'ATENDIMENTO',
    estimatedMinutes: 2,
    routePrefixes: ['/entradas/nova'],
    targetRoute: '/entradas/nova',
    requiredPermissions: ['create_entry'],
    steps: [
      {
        id: 'new-os-customer',
        title: '1. Escolha ou cadastre o cliente',
        description: 'Busque o cliente pelo nome, telefone ou código. Se for cliente novo, clique para cadastrar rapidamente sem sair da tela de Nova OS.',
        selector: '[data-tour="new-os-customer"]',
        placement: 'bottom'
      },
      {
        id: 'new-os-items',
        title: '2. Adicione itens, serviços e observações',
        description: 'Informe o modelo/equipamento, código interno ou número de série e marque os serviços solicitados. Você pode incluir vários itens na mesma OS.',
        tip: 'Se quiser agilizar entradas parecidas, use modelos já cadastrados no catálogo.',
        selector: '[data-tour="new-os-items"]',
        placement: 'top'
      },
      {
        id: 'new-os-submit',
        title: '3. Salve e imprima a comanda',
        description: 'Ao salvar a Entrada, o sistema gera o número sequencial da OS e o link/QR Code público para o cliente acompanhar o status online.',
        selector: '[data-tour="new-os-submit"]',
        placement: 'top'
      }
    ]
  },
  {
    id: 'consultar-os-linha-tempo',
    title: 'Consultar OS, Status e Linha do Tempo',
    shortDescription: 'Filtre entradas, visualize detalhes e acompanhe todo o histórico operacional da Ordem de Serviço.',
    category: 'ATENDIMENTO',
    estimatedMinutes: 2,
    routePrefixes: ['/entradas'],
    targetRoute: '/entradas',
    requiredPermissions: ['view_entries', 'create_entry'],
    steps: [
      {
        id: 'entries-filters',
        title: '1. Filtre por status, Abertura ou Encerramento',
        description: 'Use a busca, os filtros de status e o seletor Abertura | Encerramento na barra de período — ideal no fim do dia para conferir todas as OS entregues na data.',
        selector: '[data-tour="entries-filters"]',
        placement: 'bottom'
      },
      {
        id: 'entries-list',
        title: '2. Abra a OS e veja a Linha do Tempo',
        description: 'Clique em qualquer OS da lista para abrir os detalhes. Lá você encontra a aba "Linha do Tempo da OS" com quem abriu, alterou etapa técnica, deu baixa ou editou valores.',
        tip: 'A Linha do Tempo da OS fica visível para balcão e técnicos sem expor o log administrativo completo.',
        selector: '[data-tour="entries-list"]',
        placement: 'top'
      }
    ]
  },
  {
    id: 'bancada-tecnica-kanban',
    title: 'Operando a Bancada Técnica (Kanban)',
    shortDescription: 'Receba OS na bancada, registre pareceres técnicos e avance os itens para prontos.',
    category: 'BANCADA',
    estimatedMinutes: 2,
    routePrefixes: ['/bancada'],
    targetRoute: '/bancada',
    requiredPermissions: ['technical_workbench'],
    steps: [
      {
        id: 'workbench-board',
        title: '1. Controle visual por colunas e prioridades',
        description: 'Na Bancada Técnica você acompanha cada item por etapa do fluxo (Kanban), registra checklists/medições, adiciona observações técnicas e marca quando o item está pronto.',
        tip: 'Ao finalizar todos os itens de uma OS, o status geral é atualizado automaticamente para avisar o balcão.',
        selector: '[data-tour="workbench-board"]',
        placement: 'top'
      }
    ]
  },
  {
    id: 'retirada-entrega-pagamento',
    title: 'Retirada, Entrega e Formas de Pagamento',
    shortDescription: 'Conclua a entrega ao cliente, receba valores ou anote a forma de pagamento quando usar outro PDV.',
    category: 'FINANCEIRO',
    estimatedMinutes: 2,
    routePrefixes: ['/retiradas', '/caixa'],
    targetRoute: '/retiradas',
    requiredPermissions: ['register_delivery', 'manage_cash_register'],
    steps: [
      {
        id: 'pickups-list',
        title: '1. Baixa de retirada e conferência de pagamento',
        description: 'Nesta tela aparecem as OS prontas aguardando o cliente. Ao clicar para entregar, confirme os itens entregues e informe a forma de pagamento (quando habilitada pela empresa).',
        tip: 'Mesmo se a loja usar outro sistema de PDV para o caixa, o administrador pode habilitar a anotação da forma de pagamento aqui para sair nos relatórios.',
        selector: '[data-tour="pickups-list"]',
        placement: 'top'
      }
    ]
  },
  {
    id: 'equipe-permissoes-email',
    title: 'Equipe, Grupos de Permissão e Troca de E-mail',
    shortDescription: 'Gerencie colaboradores, ajuste permissões finas e corrija o e-mail de acesso de um funcionário.',
    category: 'CONFIGURACAO',
    estimatedMinutes: 2,
    routePrefixes: ['/empresa'],
    targetRoute: '/empresa',
    requiredPermissions: ['manage_users', 'manage_company'],
    steps: [
      {
        id: 'company-tabs-users',
        title: '1. Navegue pelas abas de configuração',
        description: 'Na aba "Usuários & Equipe" você cadastra funcionários, ajusta grupos de permissão, redefine senhas e usa o botão "E-mail" para corrigir o e-mail de login de qualquer colaborador sem perder o histórico.',
        selector: '[data-tour="company-tabs"]',
        placement: 'bottom'
      }
    ]
  },
  {
    id: 'hub-local-servidor',
    title: 'Hub Local LAN em Servidor Windows (Sem Login)',
    shortDescription: 'Instale o Agil OS Hub como Serviço do Windows para sincronizar vários PCs na rede mesmo antes do login.',
    category: 'CONFIGURACAO',
    estimatedMinutes: 2,
    routePrefixes: ['/empresa'],
    targetRoute: '/empresa?tab=sincronizacao',
    requiredPermissions: ['manage_company'],
    steps: [
      {
        id: 'hub-sync-tab',
        title: '1. Abra a aba Sincronização & Rede Local',
        description: 'Selecione o modo Híbrido Hub Local LAN + Nuvem e baixe o instalador oficial Windows (.exe). Ele instala o Hub como Serviço Automático do Windows (roda no boot antes mesmo do usuário logar).',
        tip: 'Depois de instalar no servidor, clique em "Parear Hub Local (1 Clique)" no navegador do servidor e teste a conexão nos outros PCs.',
        selector: '[data-tour="company-tabs"]',
        placement: 'bottom'
      }
    ]
  }
];

export function getTutorialById(id?: string | null): TutorialGuide | undefined {
  if (!id) return undefined;
  return TUTORIAL_CATALOG.find((t) => t.id === id);
}

export function canUserAccessTutorial(
  guide: TutorialGuide,
  user: Pick<Profile, 'role'> | null | undefined,
  hasPermission: (perm: string) => boolean
): boolean {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN' || user.role === 'ADMINISTRADOR') {
    return true;
  }

  if (guide.targetRoles && guide.targetRoles.length > 0 && !guide.targetRoles.includes(user.role)) {
    return false;
  }

  if (guide.requiredPermissions && guide.requiredPermissions.length > 0) {
    return guide.requiredPermissions.some((perm) => hasPermission(perm));
  }

  return true;
}

export function getAccessibleTutorials(
  user: Pick<Profile, 'role'> | null | undefined,
  hasPermission: (perm: string) => boolean
): TutorialGuide[] {
  return TUTORIAL_CATALOG.filter((guide) => canUserAccessTutorial(guide, user, hasPermission));
}

export function getTutorialsForRoute(
  pathname: string | null | undefined,
  user: Pick<Profile, 'role'> | null | undefined,
  hasPermission: (perm: string) => boolean
): { contextual: TutorialGuide[]; others: TutorialGuide[] } {
  const accessible = getAccessibleTutorials(user, hasPermission);
  const currentPath = pathname || '/';

  const contextual: TutorialGuide[] = [];
  const others: TutorialGuide[] = [];

  for (const guide of accessible) {
    const matchesRoute = guide.routePrefixes.some((prefix) => {
      if (prefix === '*') return true;
      return currentPath === prefix || currentPath.startsWith(`${prefix}/`);
    });
    if (matchesRoute) {
      contextual.push(guide);
    } else {
      others.push(guide);
    }
  }

  // Priorizar guias específicos da rota antes do guia genérico '*'
  contextual.sort((a, b) => {
    const aSpecific = !a.routePrefixes.includes('*');
    const bSpecific = !b.routePrefixes.includes('*');
    if (aSpecific === bSpecific) return 0;
    return aSpecific ? -1 : 1;
  });

  return { contextual, others };
}

export function getCompletedTutorialIds(userId?: string | null): string[] {
  if (!userId || typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markTutorialCompleted(userId: string | null | undefined, tutorialId: string): string[] {
  if (!userId || !tutorialId) return [];
  const current = getCompletedTutorialIds(userId);
  const next = current.includes(tutorialId) ? current : [...current, tutorialId];
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(`${STORAGE_KEY_PREFIX}${userId}`, JSON.stringify(next));
    } catch {
      // Ignorar erro de quota em storage
    }
  }
  return next;
}

export function resetTutorialProgress(userId?: string | null): void {
  if (!userId || typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.removeItem(`${STORAGE_KEY_PREFIX}${userId}`);
  } catch {
    // Ignorar falha ao limpar cache local
  }
}
