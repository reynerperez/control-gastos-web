import type { StatementChange } from '@/utils/statementReview';
import { isProposalId } from '@/utils/movementLinks';
import type { Proposal, ProposalDecision, ProposalResult, ReviewData } from '@/utils/proposalReview';
import { assembleTransactions } from '@/utils/assembleTransactions';
import { catalogKey, type Catalog } from './captureQueue';
import { syncCapture, watchCaptureSession } from './captureSession';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { loadHistory } from '@/utils/loadHistory';
import { useAuth } from '@/contexts/AuthContext';
import {
  AddTransactionInput,
  BreakdownItemInput,
  Budget,
  Category,
  CardPayment,
  CardStatement,
  CategoryClassification,
  CategoryGroup,
  Household,
  HouseholdMember,
  PastPurchaseSuggestion,
  PaymentMethod,
  RecurringCharge,
  RecurringChargeInput,
  Transaction,
  TransactionType,
  UpdateTransactionInput,
  Operation,
  OperationPayment,
  SplitPayment,
} from '@/types';
import { createUuid } from '@/utils/createUuid';
import { toISODate, toMonthKey } from '@/utils/format';
import type { MovementModelDraft } from '@/utils/movementDictation';
import { hasOperationBreakdown } from '@/utils/transactionBreakdown';
import { isInstallmentTransaction } from '@/utils/installments';
import { confirmationClient, supabase } from '@/utils/supabase';
import { configuredVapidKey, getPushSubscription, subscribeToPush, unsubscribeFromPush } from '@/utils/webPush';

export type NotificationPreferences = {
  web_push_payment_reminders: boolean;
  web_push_card_recommendation: boolean;
};

type NotificationSettings = {
  preferences: NotificationPreferences;
  registered: boolean;
};

type PushTestResult = { accepted: number; expired: number; failed: number };

export type ReceiptScan = {
  merchant: string | null;
  description: string | null;
  date: string | null;
  totalCents: number | null;
  currency: string | null;
  categoryId: string | null;
  payments?: { kind: 'card' | 'cash' | 'other'; lastFour: string | null; amountCents: number | null }[];
  discounts?: { label: string | null; value: string | null; itemDescription: string | null }[];
  items?: { description: string; quantity: number | null; amountCents: number | null; categoryId: string | null }[];
};


type DataContextValue = {
  /** Espacio compartido al que pertenece el usuario */
  household: Household | null;
  getNotificationSettings: () => Promise<NotificationSettings>;
  setNotificationPreference: (key: keyof NotificationPreferences, enabled: boolean) => Promise<void>;
  enableNotifications: () => Promise<void>;
  disableNotifications: () => Promise<void>;
  signOutThisDevice: () => Promise<void>;
  sendHouseholdPushTest: (householdId: string) => Promise<PushTestResult>;
  scanReceipt: (image: Blob, signal: AbortSignal) => Promise<ReceiptScan>;
  interpretDictation: (transcript: string, currentType: TransactionType, categories: Pick<Category, 'name' | 'type'>[], signal: AbortSignal) => Promise<MovementModelDraft | null>;
  /** Miembros del espacio (incluye al usuario actual) */
  householdMembers: HouseholdMember[];
  /** Une al usuario al hogar del código y mueve sus datos personales */
  joinHousehold: (code: string) => Promise<void>;
  /** Sale del espacio compartido y recibe un hogar personal nuevo */
  leaveHousehold: () => Promise<void>;
  /** Genera un código de invitación nuevo */
  regenerateInviteCode: () => Promise<string>;
  categories: Category[];
  categoryGroups: CategoryGroup[];
  categoryClassifications: CategoryClassification[];
  saveCategoryGroup: (id: string | null, input: Omit<CategoryGroup, 'id'>) => Promise<void>;
  deleteCategoryGroup: (id: string) => Promise<void>;
  saveCategoryClassification: (classification: CategoryClassification) => Promise<void>;
  deleteCategoryClassification: (id: string) => Promise<void>;
  paymentMethods: PaymentMethod[];
  cardStatements: CardStatement[];
  cardStatementsError: boolean;
  projectionError: boolean;
  addCardPayment: (statement: Pick<CardStatement, 'payment_method_id' | 'closing_date'>, payment: CardPayment) => Promise<void>;
  updateCardPayment: (payment: CardPayment) => Promise<void>;
  deleteCardPayment: (id: string) => Promise<void>;
  saveCardStatement: (statement: Omit<CardStatement, 'payments'>, exists: boolean) => Promise<void>;
  transactions: Transaction[];
  budgets: Budget[];
  /** Servicios/suscripciones recurrentes (proyecciones, no movimientos) */
  recurringCharges: RecurringCharge[];
  loading: boolean;
  historyError: boolean;
  refreshing: boolean;
  refresh: () => Promise<void>;
  operations: Operation[];
  addMovements: (rows: (AddTransactionInput & { id: string })[]) => Promise<void>;
  addTransaction: (input: AddTransactionInput, payments?: SplitPayment[], requestId?: string, items?: BreakdownItemInput[]) => Promise<void>;
  updateOperation: (id: string, input: AddTransactionInput, payments: SplitPayment[], expectedVersion?: number) => Promise<void>;
  updateTransaction: (id: string, input: UpdateTransactionInput, expectedVersion?: number) => Promise<void>;
  resolveProposal: (id: string, decision: ProposalDecision, password: string) => Promise<ProposalResult>;
  readProposal: (id: string) => Promise<ReviewData | null>;
  readTrash: typeof readTrash;
  readDismissals: typeof readDismissals;
  saveDismissal: typeof saveDismissal;
  restoreOperation: (item: TrashItem) => Promise<void>;
  deleteTransaction: (id: string, expectedVersion?: number) => Promise<void>;
  addCategory: (
    input: Omit<Category, 'id' | 'user_id' | 'created_at'>
  ) => Promise<void>;
  updateCategory: (
    id: string,
    input: Partial<Omit<Category, 'id' | 'user_id' | 'created_at'>>
  ) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  addPaymentMethod: (
    input: Omit<PaymentMethod, 'id' | 'user_id' | 'created_at'>
  ) => Promise<void>;
  updatePaymentMethod: (
    id: string,
    input: Partial<Omit<PaymentMethod, 'id' | 'user_id' | 'created_at'>>
  ) => Promise<void>;
  deletePaymentMethod: (id: string) => Promise<void>;
  /** Guarda los ítems de un desglose (reemplaza los details) y actualiza breakdown_status */
  saveBreakdown: (
    transactionId: string,
    items: BreakdownItemInput[],
    complete: boolean,
    fallback?: { description: string | null; category_id: string | null; amount: number },
    merchant?: string | null,
    newAmount?: number,
    expectedVersion?: number
  ) => Promise<void>;
  /** Busca compras pasadas por descripción para autocompletar el desglose */
  searchPastDetails: (
    query: string,
    excludeTransactionId?: string
  ) => Promise<PastPurchaseSuggestion[]>;
  setBudget: (categoryId: string, amount: number, month: Date) => Promise<void>;
  deleteBudget: (id: string) => Promise<void>;
  // ── Compromisos recurrentes ─────────────────────────────────────
  addRecurringCharge: (input: RecurringChargeInput) => Promise<void>;
  updateRecurringCharge: (
    id: string,
    input: Partial<RecurringChargeInput>
  ) => Promise<void>;
  deleteRecurringCharge: (id: string) => Promise<void>;
  /** Cierra un plan MSI: deja de proyectar las parcialidades restantes. */
  settleInstallmentPlan: (transactionId: string) => Promise<void>;
};

const DataContext = createContext<DataContextValue | undefined>(undefined);

const DEFAULT_PAYMENT_METHODS: Omit<PaymentMethod, 'id' | 'user_id' | 'created_at'>[] = [
  { name: 'Efectivo', type: 'cash', closing_day: null },
  { name: 'Tarjeta de Débito', type: 'debit', closing_day: null },
  { name: 'Tarjeta de Crédito', type: 'credit', closing_day: 15, grace_days: 20, grace_days_type: 'natural', due_day: null },
];

export function DataProvider({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const [household, setHousehold] = useState<Household | null>(null);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryGroups, setCategoryGroups] = useState<CategoryGroup[]>([]);
  const [categoryClassifications, setCategoryClassifications] = useState<CategoryClassification[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [cardStatements, setCardStatements] = useState<CardStatement[]>([]);
  const [projectionError, setProjectionError] = useState(false);
  const [cardStatementsError, setCardStatementsError] = useState(false);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recurringCharges, setRecurringCharges] = useState<RecurringCharge[]>([]);
  const [loading, setLoading] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const loadVersion = useRef(0);
  const historyOwner = useRef<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Flags para evitar race conditions en el seed
  const seedingPms = useRef(false);

  const seedDefaultPaymentMethods = useCallback(async (householdId: string) => {
    if (!user || seedingPms.current) return [];
    seedingPms.current = true;
    try {
      // Doble verificación por hogar
      const { data: check } = await supabase
        .from('payment_methods')
        .select('id')
        .eq('household_id', householdId)
        .limit(1);
      if (check && check.length > 0) {
        return [];
      }
      const rows = DEFAULT_PAYMENT_METHODS.map((p) => ({
        ...p,
        user_id: user.id,
        household_id: householdId,
      }));
      const { data, error } = await supabase
        .from('payment_methods')
        .insert(rows, { defaultToNull: false })
        .select();
      if (error) {
        console.error('Error creando métodos de pago por defecto:', error.message);
        return [];
      }
      return (data as PaymentMethod[]) ?? [];
    } finally {
      seedingPms.current = false;
    }
  }, [user]);

  const loadAll = useCallback(async () => {
    if (!user) return;

    const version = ++loadVersion.current;
    const [membershipRes, catRes, pmRes, history, budgetRes, cardStatementsRes, recurringRes, groupRes, classificationRes] = await Promise.all([
      supabase
        .from('household_members')
        .select('household_id, user_id, role, joined_at')
        .eq('user_id', user.id)
        .order('joined_at')
        .limit(1),
      supabase.from('categories').select('*').order('name'),
      supabase.from('payment_methods').select('*').order('name'),
      loadHistory<OperationPayment & { operation: Operation }>((from, to) =>
        supabase.from('transactions')
          .select('*, operation:operations(*, details:operation_details(*)), payment_method:payment_methods(*)', { count: 'exact' })
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)
      ).catch(() => null),
      supabase.from('budgets').select('*, category:categories(*)'),
      supabase.from('card_statements')
        .select('*, payments:card_payments(id, amount, paid_on)'),
      supabase
        .from('recurring_charges')
        .select('*, category:categories(*), payment_method:payment_methods(*)')
        .order('active', { ascending: false })
        .order('name'),
      supabase.from('category_groups').select('id, name, icon, color').order('name'),
      supabase.from('category_classifications')
        .select('id, name, groups:category_classification_groups(id, name, position, assignments:category_classification_assignments(category_id))')
        .order('name'),
    ]);

    if (version !== loadVersion.current) return;
    if (membershipRes.error) console.error(membershipRes.error.message);
    if (catRes.error) console.error(catRes.error.message);
    if (pmRes.error) console.error(pmRes.error.message);
    if (budgetRes.error) console.error(budgetRes.error.message);
    // La tabla puede no existir si aún no se aplicó la migración: la app
    // sigue funcionando y solo se muestra el estado vacío de compromisos.
    if (recurringRes.error) console.warn(recurringRes.error.message);

    // ── Espacio compartido + sus miembros ──────────────────────────
    const membership = (membershipRes.data?.[0] ?? null) as {
      household_id: string;
      user_id: string;
      role: HouseholdMember['role'];
      joined_at: string;
    } | null;
    const householdId = membership?.household_id ?? null;

    let currentHousehold: Household | null = null;
    let members: HouseholdMember[] = [];
    if (householdId) {
      const [householdRes, membersRes] = await Promise.all([
        supabase.from('households').select('*').eq('id', householdId).limit(1),
        supabase
          .from('household_members')
          .select('household_id, user_id, role, joined_at')
          .eq('household_id', householdId)
          .order('joined_at'),
      ]);

      currentHousehold = (householdRes.data?.[0] as Household | undefined) ?? null;
      const rows = (membersRes.data ?? []) as Omit<HouseholdMember, 'profile'>[];

      if (rows.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('*')
          .in('id', rows.map((row) => row.user_id));
        const profileById = new Map(
          ((profiles ?? []) as { id: string }[]).map((profile) => [profile.id, profile])
        );
        members = rows.map((row) => ({
          ...row,
          profile:
            (profileById.get(row.user_id) as HouseholdMember['profile']) ?? null,
        }));
      }
    }

    if (version !== loadVersion.current) return;

    // El catálogo se crea en la base al registrar el espacio.
    const cats = (catRes.data as Category[]) ?? [];

    // Seed de métodos de pago por defecto para hogares nuevos
    let pms = (pmRes.data as PaymentMethod[]) ?? [];
    if (!pmRes.error && pms.length === 0 && householdId) {
      pms = await seedDefaultPaymentMethods(householdId);
      if (pms.length === 0) {
        const { data: recheck } = await supabase
          .from('payment_methods')
          .select('*')
          .order('name');
        pms = (recheck as PaymentMethod[]) ?? [];
      }
    }

    if (version !== loadVersion.current) return;
    setHousehold(currentHousehold);
    setHouseholdMembers(members);

    // Conservar la última lectura completa solo para la misma cuenta y hogar.
    const owner = householdId ? [user.id, householdId].join('/') : null;
    const complete = history !== null && history.every(row => row.operation);
    setHistoryError(!complete);
    if (!complete && owner && historyOwner.current === owner) return;
    historyOwner.current = complete ? owner : null;
    const rows = complete ? history : [];
    if (owner && householdId && !catRes.error && !pmRes.error && pms.length) {
      const catalog: Catalog = {
        user: user.id, household: householdId,
        categories: cats.filter(c => !c.archived).map(({ id, name, type, requires_breakdown }) =>
          ({ id, name, type, requires_breakdown })),
        methods: pms.map(({ id, name }) => ({ id, name })),
      };
      try { localStorage.setItem(catalogKey, JSON.stringify(catalog)); } catch { /* Sin almacenamiento local */ }
    }
    setCategories(cats);
    setCategoryGroups(groupRes.data ?? []);
    setCategoryClassifications((classificationRes.data ?? []).map(({ id, name, groups }) => ({
      id,
      name,
      groups: [...groups].sort((a, b) => a.position - b.position).map((group) => ({
        id: group.id,
        name: group.name,
        category_ids: group.assignments.map((assignment) => assignment.category_id),
      })),
    })));
    setPaymentMethods(pms);
    setCardStatements(cardStatementsRes.data ?? []);
    setCardStatementsError(Boolean(cardStatementsRes.error));
    setProjectionError(Boolean(recurringRes.error || pmRes.error));
    setTransactions(assembleTransactions(rows, cats));
    setBudgets((budgetRes.data as Budget[]) ?? []);
    setRecurringCharges((recurringRes.data as RecurringCharge[]) ?? []);
  }, [user, seedDefaultPaymentMethods]);

  useEffect(() => {
    let active = true;
    if (!user) {
      loadVersion.current++;
      historyOwner.current = null;
      setHistoryError(false);
      setHousehold(null);
      setHouseholdMembers([]);
      setCategories([]);
      setCategoryGroups([]);
      setCategoryClassifications([]);
      setPaymentMethods([]);
      setCardStatements([]);
      setCardStatementsError(false);
      setProjectionError(false);
      setTransactions([]);
      setBudgets([]);
      setRecurringCharges([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    loadAll().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [user, loadAll]);

  useEffect(() => {
    const subscription = watchCaptureSession();
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user || !household) return;
    const sync = () => {
      void syncCapture(user.id, household.id).then(sent => {
        if (sent) return loadAll();
      }).catch(() => {});
    };
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('focus', sync);
    };
  }, [user, household?.id, loadAll]);

  const persistOperation = useCallback(async (
    id: string, input: AddTransactionInput, payments: SplitPayment[],
    existing?: Operation, details?: Pick<NonNullable<Transaction['details']>[number], 'category_id' | 'description' | 'quantity' | 'unit_price'>[]
  ) => {
    if (!household) throw new Error('Tu espacio compartido aún no está listo. Recarga la página.');
    const { error } = await supabase.rpc('save_operation', {
      p_id: id,
      p_household: household.id,
      p_expected_version: existing?.version ?? null,
      p_data: {
        ...input,
        details: (details ?? [{
          category_id: input.category_id, description: input.description,
          quantity: 1, unit_price: input.amount,
        }]).map((detail) => ({
          category_id: detail.category_id, description: detail.description,
          quantity: detail.quantity, unit_price: detail.unit_price,
        })),
      },
      p_payments: payments.map((payment) => ({
        ...payment, payment_method_id: payment.method_id,
        purchase_type: payment.purchase_type ?? 'one_time',
      })),
    });
    if (error) throw new Error(error.message);
    await loadAll();
  }, [household, loadAll]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  }, [loadAll]);

  const disableNotifications = useCallback(async () => {
    const subscription = await getPushSubscription();
    if (!subscription?.endpoint || !user) return;
    const [removal, browser] = await Promise.allSettled([
      supabase.from('web_push_subscriptions').delete().eq('user_id', user.id).eq('endpoint', subscription.endpoint),
      unsubscribeFromPush(),
    ]);
    const removed = removal.status === 'fulfilled' && !removal.value.error;
    const unsubscribed = browser.status === 'fulfilled' && browser.value;
    if (!removed && !unsubscribed && await getPushSubscription()) {
      throw new Error('No se pudieron desactivar las notificaciones de este dispositivo. Intenta de nuevo.');
    }
  }, [user]);

  const getNotificationSettings = useCallback(async (): Promise<NotificationSettings> => {
    const subscription = await getPushSubscription();
    const [preferences, device] = await Promise.all([
      supabase.from('user_preferences').select('web_push_payment_reminders, web_push_card_recommendation').maybeSingle(),
      subscription?.endpoint
        ? supabase.from('web_push_subscriptions').select('id').eq('endpoint', subscription.endpoint).maybeSingle()
        : null,
    ]);
    if (preferences.error || device?.error) throw new Error('No se pudo consultar la configuración de notificaciones.');
    return {
      preferences: preferences.data ?? { web_push_payment_reminders: false, web_push_card_recommendation: false },
      registered: Boolean(device?.data && Notification.permission === 'granted'),
    };
  }, []);

  // Solo se consulta al abrir un enlace de revisión y al comprobar su vigencia.
  const authorId = user?.id;
  const homeId = household?.id;
  const readProposal = useCallback(async (id: string): Promise<ReviewData | null> => {
    if (!authorId || !homeId || !isProposalId(id)) return null;
    const { data, error } = await supabase.from('mcp_proposals')
      .select('id, expires_at, changes, result')
      .eq('id', id).eq('user_id', authorId).eq('household_id', homeId).maybeSingle();
    if (error) throw new Error('No se pudo consultar la propuesta.');
    const proposal = data as Proposal | null;
    const changes = data?.changes as (StatementChange | Proposal['changes'][number])[] | undefined;
    if (proposal && changes?.length && changes.every((row): row is StatementChange => 'kind' in row && row.kind === 'statement')) {
      if (!proposal.result && !(Date.parse(proposal.expires_at) > Date.now())) return null;
      return { proposal: { ...proposal, changes: [] }, statements: changes, operations: [], categories: [] };
    }
    if (proposal?.result) return { proposal, operations: [], categories: [] };
    if (!proposal || !(Date.parse(proposal.expires_at) > Date.now())) return null;
    const ids = proposal.changes.map(change => change.operation_id);
    const [operations, categories] = await Promise.all([
      supabase.from('operations')
        .select('id, version, date, amount, merchant, type, breakdown_status, transactions(id, purchase_type), details:operation_details(id, description, category_id)')
        .eq('household_id', homeId).in('id', ids),
      supabase.from('categories').select('id, name, icon, color, archived')
        .eq('household_id', homeId).eq('type', 'expense').order('name'),
    ]);
    if (operations.error || categories.error) throw new Error('No se pudieron comprobar los gastos.');
    if (Date.parse(proposal.expires_at) <= Date.now()) return null;
    return { proposal, operations: operations.data, categories: categories.data };
  }, [authorId, homeId]);

  const value = useMemo<DataContextValue>(
    () => ({
      household,
      householdMembers,
      getNotificationSettings,
      setNotificationPreference: async (key, enabled) => {
        if (!user) throw new Error('Inicia sesión para guardar tus preferencias.');
        const { error } = await supabase.from('user_preferences').upsert({ user_id: user.id, [key]: enabled });
        if (error) throw new Error('No se pudo guardar la preferencia.');
      },
      enableNotifications: async () => {
        if (!user) throw new Error('Inicia sesión para activar las notificaciones.');
        if (!configuredVapidKey) throw new Error('Este entorno aún no tiene una clave pública VAPID configurada.');
        const subscription = await subscribeToPush(configuredVapidKey, { replace: true });
        const { endpoint, keys } = subscription;
        if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('El navegador devolvió una suscripción incompleta.');
        const { error } = await supabase.from('web_push_subscriptions')
          .upsert({ user_id: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: 'endpoint' });
        if (error) throw new Error('No se pudo registrar este dispositivo. Si pertenece a otra cuenta, cancela la suscripción antes de volver a activarla.');
      },
      disableNotifications,
      signOutThisDevice: async () => {
        try {
          await disableNotifications();
          await signOut();
        } catch (failure) {
          window.alert(failure instanceof Error ? failure.message : 'No se pudo cerrar la sesión.');
        }
      },
      sendHouseholdPushTest: async (householdId) => {
        const { data, error } = await supabase.functions.invoke<PushTestResult>('web-push', { body: { householdId } });
        if (error) {
          const response = 'context' in error ? error.context : null;
          const failure = response instanceof Response ? await response.json().catch(() => null) : null;
          throw new Error(failure?.error ?? 'No se pudo enviar la prueba al espacio.');
        }
        if (!data) throw new Error('El servidor no devolvió el resultado del envío.');
        return data;
      },
      scanReceipt: async (image, signal) => {
        const { data, error } = await supabase.functions.invoke<ReceiptScan>('scan-receipt', {
          body: image,
          signal,
        });
        if (error) {
          const response = 'context' in error ? error.context : null;
          const failure = response instanceof Response ? await response.json().catch(() => null) : null;
          throw new Error(failure?.error ?? 'No se pudo escanear el ticket. Puedes reintentar o capturar el gasto manualmente.');
        }
        if (!data) throw new Error('El servidor no devolvió el resultado del escaneo.');
        return data;
      },
      interpretDictation: async (transcript, currentType, categories, signal) => {
        const { data, error } = await supabase.functions.invoke<MovementModelDraft>('scan-receipt', {
          body: { transcript, currentType, today: toISODate(new Date()), categories: categories.slice(0, 100) },
          signal,
        });
        return error ? null : data;
      },
      joinHousehold: async (code) => {
        const clean = code.trim().toUpperCase();
        if (!clean) throw new Error('Escribe un código de invitación.');
        const { error } = await supabase.rpc('join_household', { p_code: clean });
        if (error) throw new Error(translateHouseholdError(error.message));
        await loadAll();
      },
      leaveHousehold: async () => {
        const { error } = await supabase.rpc('leave_household');
        if (error) throw new Error(translateHouseholdError(error.message));
        await loadAll();
      },
      regenerateInviteCode: async () => {
        const { data, error } = await supabase.rpc('regenerate_invite_code');
        if (error) throw new Error(translateHouseholdError(error.message));
        const code = String(data ?? '');
        setHousehold((prev) => (prev ? { ...prev, invite_code: code } : prev));
        return code;
      },
      categories,
      categoryGroups,
      categoryClassifications,
      paymentMethods,
      cardStatements,
      cardStatementsError,
      projectionError,
      addCardPayment: async ({ payment_method_id, closing_date }, payment) => {
        const statement = cardStatements.find((item) =>
          item.payment_method_id === payment_method_id && item.closing_date === closing_date);
        if (!statement) throw new Error('Confirma el corte antes de registrar un pago.');
        const { error } = await supabase.rpc('record_card_payment', {
          p_id: payment.id, p_method: statement.payment_method_id,
          p_closing: statement.closing_date, p_due: statement.due_date,
          p_amount_due: statement.amount_due, p_amount: payment.amount, p_paid_on: payment.paid_on,
          p_minimum_payment: statement.minimum_payment ?? null,
        });
        if (error) throw new Error('No se pudo registrar el abono. Revisa los datos e intenta de nuevo.');
        await loadAll();
      },
      updateCardPayment: async ({ id, amount, paid_on }) => {
        const { data, error } = await supabase.from('card_payments')
          .update({ amount, paid_on }).eq('id', id).select('id').maybeSingle();
        if (error || !data) throw new Error('No se pudo actualizar el abono. Recarga la página.');
        await loadAll();
      },
      deleteCardPayment: async (id) => {
        const { error } = await supabase.from('card_payments').delete().eq('id', id);
        if (error) throw new Error('No se pudo eliminar el abono. Intenta de nuevo.');
        await loadAll();
      },
      saveCardStatement: async (statement, exists) => {
        const { payment_method_id, closing_date, ...amountsAndDueDate } = statement;
        const table = supabase.from('card_statements');
        const query = exists
          ? table.update(amountsAndDueDate).eq('payment_method_id', payment_method_id).eq('closing_date', closing_date)
          : table.insert(statement);
        const { data, error } = await query.select('closing_date').maybeSingle();
        if (error || !data) throw new Error('No se pudo guardar el corte. Recarga la página.');
        await loadAll();
      },
      transactions,
      budgets,
      recurringCharges,
      loading,
      historyError,
      refreshing,
      refresh,
      operations: [...new Map(transactions.flatMap((tx) => tx.operation ? [[tx.operation.id, tx.operation] as const] : [])).values()],
      addMovements: async (rows) => {
        if (!household) throw new Error('Tu espacio compartido aún no está listo.');
        const { error } = await supabase.rpc('add_movements', { p_household: household.id, p_rows: rows });
        if (error) throw new Error(error.code === 'P0001' ? error.message :
          'No se pudo confirmar el guardado. Intenta de nuevo.');
        await loadAll();
      },
      addTransaction: async (input, payments, requestId, items) => {
        const charges = payments ?? [{
          method_id: input.payment_method_id!, amount: input.amount,
          purchase_type: input.purchase_type, installments_count: input.installments_count,
          installments_start_date: input.installments_start_date,
        }];
        await persistOperation(requestId ?? createUuid(), {
          ...input, breakdown_status: input.breakdown_status === 'pending' ? 'pending' : 'not_required',
        }, charges, undefined, items?.length ? items.map(item => ({
          category_id: item.category_id, description: item.description, quantity: 1, unit_price: item.amount,
        })) : undefined);
      },
      updateOperation: async (id, input, payments, expectedVersion) => {
        const operation = transactions.find((tx) => tx.operation_id === id)?.operation;
        if (!operation) throw new Error('La operación ya no existe. Recarga la página.');
        const hasBreakdown = hasOperationBreakdown(operation);
        const details = hasBreakdown ? operation.details : undefined;
        await persistOperation(id, input, payments, { ...operation, version: expectedVersion ?? operation.version }, details);
      },
      updateTransaction: async (id, input, expectedVersion) => {
        const tx = transactions.find((entry) => entry.id === id);
        const operation = tx?.operation;
        if (!tx || !operation) throw new Error('La operación ya no existe. Recarga la página.');
        const hasBreakdown = hasOperationBreakdown(operation);
        const split = operation.transactions.length > 1;
        if (split && input.amount !== undefined && input.amount !== tx.amount) {
          throw new Error('Edita el reparto de pagos desde la operación completa.');
        }
        const amount = !hasBreakdown && !split ? input.amount ?? operation.amount : operation.amount;
        const details = hasBreakdown ? operation.details : operation.details.map((detail, index) => index === 0 ? {
          ...detail,
          category_id: input.category_id === undefined ? detail.category_id : input.category_id,
          description: input.description === undefined ? detail.description : input.description,
          unit_price: !split && operation.details.length === 1 ? amount / detail.quantity : detail.unit_price,
        } : detail);
        await persistOperation(operation.id, {
          ...operation, ...input, amount,
          category_id: details[0]?.category_id ?? null,
          description: details[0]?.description ?? null,
          payment_method_id: tx.payment_method_id,
        }, operation.transactions.map((payment) => ({
          id: payment.id, method_id: payment.id === id && input.payment_method_id !== undefined
            ? input.payment_method_id! : payment.payment_method_id!,
          amount: !split ? amount : payment.amount,
          purchase_type: payment.id === id ? input.purchase_type ?? payment.purchase_type : payment.purchase_type,
          installments_count: payment.id === id ? input.installments_count ?? payment.installments_count : payment.installments_count,
          installments_start_date: payment.id === id ? input.installments_start_date ?? payment.installments_start_date : payment.installments_start_date,
        })), { ...operation, version: expectedVersion ?? operation.version }, details);
      },
      resolveProposal: async (id, decision, password) => {
        if (!user?.email || !household || !password || !isProposalId(id)) throw new Error('Comprueba tu sesión.');
        const params = { p_id: id, p_household: household.id, p_decision: decision };
        const prepared = await supabase.rpc('prepare_mcp_review', params);
        if (prepared.error) throw new Error('No se pudo verificar la propuesta. Revisa su estado.');
        const client = confirmationClient();
        try {
          const login = await client.auth.signInWithPassword({ email: user.email, password });
          if (login.error || login.data.user?.id !== user.id) throw new Error('No pudimos confirmar tu identidad. Comprueba tu contraseña.');
          const { data, error } = await client.rpc(decision.action === 'reconcile' ? 'resolve_statement_review' : 'resolve_mcp_proposal', params);
          if (error && decision.action === 'reconcile' && error.code === 'P0001') throw new Error(error.message);
          if (error || !data) throw new Error('No pudimos confirmar el resultado. Vuelve a revisar la propuesta.');
          if (data.status === 'aplicada') void loadAll();
          return data as ProposalResult;
        } finally {
          await client.auth.signOut({ scope: 'local' }).catch(() => {});
        }
      },
      readProposal, readTrash, readDismissals, saveDismissal,
      restoreOperation: async (item) => {
        const { error } = await supabase.rpc('restore_operation', { p_id: item.id, p_expected_version: item.version });
        if (error) throw new Error('No se pudo recuperar la operación.');
        await loadAll();
      },
      deleteTransaction: async (id, expectedVersion) => {
        const operation = transactions.find((tx) => tx.id === id)?.operation;
        if (!operation) throw new Error('La operación ya no existe. Recarga la página.');
        const { error } = await supabase.rpc('trash_operation', {
          p_id: operation.id, p_expected_version: expectedVersion ?? operation.version,
        });
        if (error) throw new Error(error.message);
        await loadAll();
      },
      saveCategoryGroup: async (id, input) => {
        if (!household) throw new Error('Tu espacio compartido aún no está listo.');
        const query = supabase.from('category_groups');
        const { error } = id
          ? await query.update(input).eq('id', id).eq('household_id', household.id)
          : await query.insert({ ...input, household_id: household.id });
        if (error?.code === '23505') throw new Error('Ya existe un grupo de categorías con ese nombre.');
        if (error) throw new Error(error.message);
        await loadAll();
      },
      deleteCategoryGroup: async (id) => {
        const { error } = await supabase.from('category_groups').delete().eq('id', id);
        if (error) throw new Error(error.message);
        await loadAll();
      },
      saveCategoryClassification: async ({ id, name, groups }) => {
        if (!household) throw new Error('Tu espacio compartido aún no está listo.');
        const { error } = await supabase.rpc('save_category_classification', {
          p_household: household.id, p_id: id, p_name: name, p_groups: groups,
        });
        if (error?.code === '23505') throw new Error('Revisa que el nombre y las asignaciones no estén duplicados.');
        if (error) throw new Error(error.message);
        await loadAll();
      },
      deleteCategoryClassification: async (id) => {
        const { error } = await supabase.from('category_classifications').delete().eq('id', id);
        if (error) throw new Error(error.message);
        await loadAll();
      },
      addCategory: async (input) => {
        if (!user) return;
        if (!household) {
          throw new Error('Tu espacio compartido aún no está listo. Recarga la página.');
        }
        // Validar que no exista una categoría con el mismo nombre y tipo
        const { data: existing } = await supabase
          .from('categories')
          .select('id')
          .eq('household_id', household.id)
          .eq('name', input.name.trim())
          .eq('type', input.type)
          .limit(1);
        if (existing && existing.length > 0) {
          throw new Error(`Ya existe una categoría "${input.name.trim()}" de tipo ${input.type === 'expense' ? 'gasto' : 'ingreso'}.`);
        }
        const { error } = await supabase
          .from('categories')
          .insert({
            ...input,
            user_id: user.id,
            household_id: household.id,
            name: input.name.trim(),
          });
        if (error) throw new Error(error.message);
        await loadAll();
      },
      updateCategory: async (id, input) => {
        // Si se está cambiando el nombre, validar que no exista otro con el mismo nombre
        if (input.name && user) {
          const cat = categories.find((c) => c.id === id);
          const { data: existing } = await supabase
            .from('categories')
            .select('id')
            .eq('household_id', household?.id ?? '')
            .eq('name', input.name.trim())
            .eq('type', cat?.type ?? 'expense')
            .neq('id', id)
            .limit(1);
          if (existing && existing.length > 0) {
            throw new Error(`Ya existe otra categoría "${input.name.trim()}" con el mismo tipo.`);
          }
          input = { ...input, name: input.name.trim() };
        }
        const { error } = await supabase
          .from('categories')
          .update(input)
          .eq('id', id);
        if (error) throw new Error(error.message);
        await loadAll();
      },
      deleteCategory: async (id) => {
        const { error } = await supabase.from('categories').delete().eq('id', id);
        if (error) throw new Error(error.message);
        await loadAll();
      },
      addPaymentMethod: async (input) => {
        if (!user) return;
        if (!household) {
          throw new Error('Tu espacio compartido aún no está listo. Recarga la página.');
        }
        // Validar que no exista un método de pago con el mismo nombre
        const { data: existing } = await supabase
          .from('payment_methods')
          .select('id')
          .eq('household_id', household.id)
          .eq('name', input.name.trim())
          .limit(1);
        if (existing && existing.length > 0) {
          throw new Error(`Ya existe un método de pago "${input.name.trim()}".`);
        }
        const { error } = await supabase
          .from('payment_methods')
          .insert({
            ...input,
            user_id: user.id,
            household_id: household.id,
            name: input.name.trim(),
          });
        if (error) throw new Error(error.message);
        await loadAll();
      },
      updatePaymentMethod: async (id, input) => {
        const { error } = await supabase
          .from('payment_methods')
          .update(input)
          .eq('id', id);
        if (error) throw new Error(error.message);
        await loadAll();
      },
      deletePaymentMethod: async (id) => {
        const { error } = await supabase.from('payment_methods').delete().eq('id', id);
        if (error) throw new Error(error.code === '23503'
          ? 'Este medio de pago tiene movimientos registrados. Reasigna sus pagos o elimina las operaciones antes de quitarlo.'
          : error.message);
        await loadAll();
      },
      saveBreakdown: async (transactionId, items, complete, fallback, merchant, newAmount, expectedVersion) => {
        const tx = transactions.find((entry) => entry.id === transactionId);
        const operation = tx?.operation;
        if (!tx || !operation) throw new Error('La operación ya no existe. Recarga la página.');
        if (newAmount !== undefined && newAmount !== operation.amount) {
          throw new Error('Corrige el total y el reparto desde la operación antes de finalizar el desglose.');
        }
        const details = items.length > 0 ? items.map((item) => ({
          id: createUuid(), operation_id: operation.id, category_id: item.category_id,
          description: item.description, quantity: 1, unit_price: item.amount, created_at: '',
        })) : fallback ? [{
          id: createUuid(), operation_id: operation.id, category_id: fallback.category_id,
          description: fallback.description, quantity: 1, unit_price: fallback.amount, created_at: '',
        }] : [];
        await persistOperation(operation.id, {
          ...operation, breakdown_status: complete ? 'completed' : 'pending',
          merchant: merchant === undefined ? operation.merchant : merchant,
          payment_method_id: tx.payment_method_id, category_id: null, description: null,
        }, operation.transactions.map((payment) => ({
          ...payment, method_id: payment.payment_method_id!,
        })), { ...operation, version: expectedVersion ?? operation.version }, details);
      },
      searchPastDetails: async (query, excludeTransactionId) => {
        if (!user || query.trim().length < 2) return [];
        let q = supabase
          .from('operation_details')
          .select(
            'description, unit_price, category_id, category:categories(*)'
          )
          .ilike('description', `%${query.trim()}%`)
          .not('description', 'is', null)
          .order('created_at', { ascending: false })
          .limit(15);
        if (excludeTransactionId) {
          const operationId = transactions.find((tx) => tx.id === excludeTransactionId)?.operation_id;
          if (operationId) q = q.neq('operation_id', operationId);
        }
        const { data, error } = await q;
        if (error) {
          console.error('Error buscando compras pasadas:', error.message);
          return [];
        }
        // Deduplicamos por descripción
        const seen = new Set<string>();
        const out: PastPurchaseSuggestion[] = [];
        for (const d of (data ?? []) as any[]) {
          const desc = String(d.description ?? '').trim();
          if (!desc || seen.has(desc)) continue;
          seen.add(desc);
          out.push({
            description: desc,
            category_id: d.category?.archived ? null : d.category_id,
            unit_price: Number(d.unit_price),
            category: d.category?.archived ? null : d.category,
          });
        }
        return out.slice(0, 6);
      },
      setBudget: async (categoryId, amount, month) => {
        if (!user) return;
        if (!household) {
          throw new Error('Tu espacio compartido aún no está listo. Recarga la página.');
        }
        const monthKey = toMonthKey(month);
        const { error } = await supabase.from('budgets').upsert(
          {
            user_id: user.id,
            household_id: household.id,
            category_id: categoryId,
            amount,
            month: monthKey,
          },
          { onConflict: 'household_id,category_id,month' }
        );
        if (error) throw new Error(error.message);
        await loadAll();
      },
      deleteBudget: async (id) => {
        const { error } = await supabase.from('budgets').delete().eq('id', id);
        if (error) throw new Error(error.message);
        setBudgets((prev) => prev.filter((b) => b.id !== id));
      },
      // ── Compromisos recurrentes ─────────────────────────────────
      addRecurringCharge: async (input) => {
        if (!user) return;
        if (!household) {
          throw new Error('Tu espacio compartido aún no está listo. Recarga la página.');
        }
        if (!input.name.trim()) throw new Error('Escribe un nombre para el compromiso.');
        if (!input.amount || input.amount <= 0) {
          throw new Error('El monto debe ser mayor a cero.');
        }
        if (input.charge_day < 1 || input.charge_day > 31) {
          throw new Error('El día de cobro debe estar entre 1 y 31.');
        }
        const { error } = await supabase.from('recurring_charges').insert({
          ...input,
          user_id: user.id,
          household_id: household.id,
          name: input.name.trim(),
        });
        if (error) throw new Error(error.message);
        await loadAll();
      },
      updateRecurringCharge: async (id, input) => {
        if (input.name !== undefined && !input.name.trim()) {
          throw new Error('Escribe un nombre para el compromiso.');
        }
        if (input.amount !== undefined && input.amount <= 0) {
          throw new Error('El monto debe ser mayor a cero.');
        }
        if (
          input.charge_day !== undefined &&
          (input.charge_day < 1 || input.charge_day > 31)
        ) {
          throw new Error('El día de cobro debe estar entre 1 y 31.');
        }
        const payload: Record<string, unknown> = { ...input };
        if (input.name !== undefined) payload.name = input.name.trim();
        const { error } = await supabase
          .from('recurring_charges')
          .update(payload)
          .eq('id', id);
        if (error) throw new Error(error.message);
        await loadAll();
      },
      deleteRecurringCharge: async (id) => {
        const { error } = await supabase.from('recurring_charges').delete().eq('id', id);
        if (error) throw new Error(error.message);
        setRecurringCharges((prev) => prev.filter((charge) => charge.id !== id));
      },
      /**
       * Liquida anticipadamente un plan MSI. No crea el movimiento de pago:
       * solo cierra la proyección para que deje de aparecer en los periodos.
       * El usuario registra el pago real con "Nuevo movimiento".
       */
      settleInstallmentPlan: async (transactionId) => {
        const transaction = transactions.find((entry) => entry.id === transactionId);
        if (!isInstallmentTransaction(transaction)) {
          throw new Error('Este movimiento no tiene un plan de MSI activo.');
        }
        const { error } = await supabase.rpc('settle_operation_installments', {
          p_transaction: transactionId,
        });
        if (error) throw new Error(error.message);
        await loadAll();
      },
    }),
    [
      household,
      householdMembers,
      categories,
      categoryGroups,
      categoryClassifications,
      paymentMethods,
      cardStatements,
      cardStatementsError,
      projectionError,
      transactions,
      budgets,
      recurringCharges,
      loading,
      historyError,
      refreshing,
      refresh,
      persistOperation,
      readProposal,
      disableNotifications,
      getNotificationSettings,
      signOut,
      user,
      loadAll,
    ]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

/** Traduce los errores de las RPC de hogar a mensajes claros en español. */
function translateHouseholdError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('código de invitación inválido')) {
    return 'El código de invitación no existe. Revísalo e inténtalo de nuevo.';
  }
  if (m.includes('ya compartes un espacio')) {
    return 'Ya compartes un espacio. Sal de él antes de unirte a otro.';
  }
  if (m.includes('no compartes tu espacio')) {
    return 'Tu espacio ya es personal: no hay nadie más en él.';
  }
  if (m.includes('no perteneces')) {
    return 'No encontramos tu espacio compartido. Recarga la página.';
  }
  if (m.includes('debes iniciar sesión')) {
    return 'Tu sesión expiró. Vuelve a iniciar sesión.';
  }
  return message;
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) {
    throw new Error('useData debe usarse dentro de un DataProvider');
  }
  return ctx;
}

export type { TransactionType };

export type TrashItem = Pick<Operation, 'id' | 'merchant' | 'amount' | 'date' | 'version'> & { deleted_at: string };

async function readTrash(householdId: string) {
  return loadHistory<TrashItem>((from, to) => supabase.rpc('trashed_operations', { p_household: householdId }, { count: 'exact' })
    .order('deleted_at', { ascending: false }).order('id').range(from, to));
}

async function readDismissals(householdId: string) {
  return loadHistory<{ id: string }>(async (from, to) => {
    const page = await supabase.from('dismissed_duplicates').select('first_id,second_id', { count: 'exact' })
      .eq('household_id', householdId).order('first_id').order('second_id').range(from, to);
    return { ...page, data: page.data?.map(row => ({ id: row.first_id + ':' + row.second_id })) ?? null };
  });
}

async function saveDismissal(householdId: string, pair?: { first: Operation; second: Operation }) {
  const table = supabase.from('dismissed_duplicates');
  const { error } = pair ? await table.insert({
    household_id: householdId, first_id: pair.first.id, second_id: pair.second.id,
    first_version: pair.first.version, second_version: pair.second.version,
  }) : await table.delete().eq('household_id', householdId);
  if (error && error.code !== '23505') throw new Error('No se pudo actualizar la revisión.');
}
