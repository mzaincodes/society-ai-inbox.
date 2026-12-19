/**
 * Departments and record types. One definition drives:
 *   - which fields the review UI shows (served at GET /api/meta)
 *   - which fields are required (→ follow-up questions)
 *   - validation on approval (commit)
 */
export const DEPARTMENTS = [
  { key: 'sales', label: 'Sales', color: 'blue' },
  { key: 'finance', label: 'Finance', color: 'emerald' },
  { key: 'recovery', label: 'Recovery', color: 'amber' },
  { key: 'customer_service', label: 'Customer Service & Complaints', color: 'rose' },
  { key: 'marketing', label: 'Marketing & Leads', color: 'violet' },
  { key: 'transfer_possession', label: 'File Transfer & Possession', color: 'cyan' },
] as const;

export type DepartmentKey = (typeof DEPARTMENTS)[number]['key'];

export type FieldType = 'text' | 'textarea' | 'phone' | 'money' | 'int' | 'date' | 'plot' | 'select' | 'boolean' | 'cnic' | 'promises';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  derived?: boolean;
  help?: string;
  /** Roman-Urdu phrase used when asking for this field in a follow-up */
  askUr?: string;
  askEn?: string;
}

export interface RecordTypeDef {
  key: RecordTypeKey;
  label: string;
  department: DepartmentKey;
  fields: FieldDef[];
  /** At least one of these groups must be present (each group: any field present) */
  requireOneOf?: string[][];
}

export const COMPLAINT_CATEGORIES = ['street_light', 'water', 'sewerage', 'electricity', 'gas', 'security', 'cleanliness', 'roads', 'parks', 'noise', 'construction', 'other'];
export const FINANCE_QUERY_TYPES = ['late_fee_dispute', 'payment_not_reflected', 'refund', 'statement_request', 'adjustment', 'other'];
export const LEAD_SOURCES = ['advertisement', 'facebook_ad', 'referral', 'walk_in', 'whatsapp', 'website', 'dealer', 'other'];
export const PAYMENT_METHODS = ['cash', 'bank', 'online', 'cheque'];

export const RECORD_TYPES = {
  Booking: {
    key: 'Booking',
    label: 'Plot Booking',
    department: 'sales',
    fields: [
      { key: 'plotId', label: 'Plot', type: 'plot', required: true, askUr: 'plot number (jaise A-118)', askEn: 'the plot number (e.g. A-118)' },
      { key: 'sizeMarla', label: 'Size (marla)', type: 'int' },
      { key: 'clientName', label: 'Client name', type: 'text', required: true, askUr: 'client ka poora naam', askEn: "the client's full name" },
      { key: 'clientPhone', label: 'Client phone', type: 'phone', required: true, askUr: 'client ka phone number', askEn: "the client's phone number" },
      { key: 'totalPrice', label: 'Total price', type: 'money', required: true, askUr: 'plot ki total price', askEn: 'the total price' },
      { key: 'tokenAmount', label: 'Token / down payment', type: 'money', required: true, askUr: 'token amount', askEn: 'the token amount' },
      { key: 'tokenMethod', label: 'Token method', type: 'select', options: PAYMENT_METHODS },
      { key: 'planMonths', label: 'Installment plan (months)', type: 'int' },
      { key: 'monthlyInstallment', label: 'Monthly installment', type: 'money', derived: true, help: '(total − token) ÷ months' },
      { key: 'dealerName', label: 'Dealer', type: 'text' },
      { key: 'dealerAgentName', label: 'Dealer agent', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
  },
  PaymentRecord: {
    key: 'PaymentRecord',
    label: 'Payment Received',
    department: 'finance',
    fields: [
      { key: 'plotId', label: 'Plot', type: 'plot', required: true, askUr: 'yeh payment kis plot number ki hai', askEn: 'which plot this payment is for' },
      { key: 'payerName', label: 'Payer name', type: 'text' },
      { key: 'amount', label: 'Amount', type: 'money', required: true, askUr: 'payment ki amount', askEn: 'the amount paid' },
      { key: 'depositDate', label: 'Deposit date', type: 'date', required: true, askUr: 'payment kis tareekh ko jama karwai', askEn: 'the deposit date' },
      { key: 'method', label: 'Method', type: 'select', options: PAYMENT_METHODS },
      { key: 'bank', label: 'Bank', type: 'text' },
      { key: 'reference', label: 'Slip / reference no.', type: 'text' },
      { key: 'accountLast4', label: 'Account (last 4)', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
  },
  FinanceQuery: {
    key: 'FinanceQuery',
    label: 'Finance Query / Dispute',
    department: 'finance',
    fields: [
      { key: 'plotId', label: 'Plot', type: 'plot', required: true, askUr: 'aapka plot number', askEn: 'your plot number' },
      { key: 'queryType', label: 'Query type', type: 'select', options: FINANCE_QUERY_TYPES, required: true },
      { key: 'claimedPaymentDate', label: 'Claimed payment date', type: 'date' },
      { key: 'claimedAmount', label: 'Claimed amount', type: 'money' },
      { key: 'description', label: 'Description', type: 'textarea', required: true },
      { key: 'resolution', label: 'Recommended resolution', type: 'textarea', derived: true },
      { key: 'waiveLateFee', label: 'Waive late fee on approval', type: 'boolean', derived: true },
    ],
  },
  RecoveryCase: {
    key: 'RecoveryCase',
    label: 'Recovery / Promise to Pay',
    department: 'recovery',
    fields: [
      { key: 'plotId', label: 'Plot', type: 'plot', required: true, askUr: 'plot number', askEn: 'the plot number' },
      { key: 'ownerName', label: 'Owner name', type: 'text' },
      { key: 'overdueCount', label: 'Overdue installments', type: 'int' },
      { key: 'overdueAmount', label: 'Overdue amount (from ledger)', type: 'money', derived: true },
      { key: 'promises', label: 'Promises to pay', type: 'promises' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
  },
  Complaint: {
    key: 'Complaint',
    label: 'Complaint',
    department: 'customer_service',
    fields: [
      { key: 'plotId', label: 'Plot', type: 'plot' },
      { key: 'location', label: 'Location', type: 'text', askUr: 'masla kis jagah/plot ke paas hai', askEn: 'where the problem is (plot or street)' },
      { key: 'category', label: 'Category', type: 'select', options: COMPLAINT_CATEGORIES, required: true },
      { key: 'description', label: 'Description', type: 'textarea', required: true },
      { key: 'reportedSince', label: 'Problem since', type: 'date' },
      { key: 'priority', label: 'Priority', type: 'select', options: ['low', 'medium', 'high', 'urgent'] },
    ],
    requireOneOf: [['plotId', 'location']],
  },
  Lead: {
    key: 'Lead',
    label: 'Sales Lead',
    department: 'marketing',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, askUr: 'client ka naam', askEn: 'the name' },
      { key: 'phone', label: 'Phone', type: 'phone', required: true, askUr: 'client ka phone number', askEn: 'a phone number' },
      { key: 'source', label: 'Source', type: 'select', options: LEAD_SOURCES },
      { key: 'sizeMarla', label: 'Size interest (marla)', type: 'int', askUr: 'kitne marla ka plot chahiye', askEn: 'the plot size' },
      { key: 'blockPreference', label: 'Preferred block', type: 'text' },
      { key: 'budgetMin', label: 'Budget min', type: 'money' },
      { key: 'budgetMax', label: 'Budget max', type: 'money', askUr: 'budget kitna hai', askEn: 'the budget' },
      { key: 'callbackRequested', label: 'Callback requested', type: 'boolean' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
    requireOneOf: [['sizeMarla', 'budgetMax', 'budgetMin', 'blockPreference']],
  },
  TransferRequest: {
    key: 'TransferRequest',
    label: 'File Transfer',
    department: 'transfer_possession',
    fields: [
      { key: 'plotId', label: 'Plot', type: 'plot', required: true, askUr: 'plot number', askEn: 'the plot number' },
      { key: 'fromOwnerName', label: 'Current owner', type: 'text' },
      { key: 'toPersonName', label: 'Transfer to (name)', type: 'text', required: true, askUr: 'jis ke naam transfer karna hai us ka naam', askEn: 'the name of the new owner' },
      { key: 'toPersonCnic', label: 'New owner CNIC', type: 'cnic', required: true, askUr: 'naye owner ka CNIC number', askEn: "the new owner's CNIC" },
      { key: 'toPersonPhone', label: 'New owner phone', type: 'phone' },
      { key: 'reason', label: 'Reason', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
  },
  PossessionRequest: {
    key: 'PossessionRequest',
    label: 'Possession Request',
    department: 'transfer_possession',
    fields: [
      { key: 'plotId', label: 'Plot', type: 'plot', required: true, askUr: 'plot number', askEn: 'the plot number' },
      { key: 'ownerName', label: 'Owner', type: 'text' },
      { key: 'requestedDate', label: 'Requested date', type: 'date' },
      { key: 'duesCleared', label: 'Dues cleared (ledger)', type: 'boolean', derived: true },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
  },
} satisfies Record<string, Omit<RecordTypeDef, 'key'> & { key: string }>;

export type RecordTypeKey = keyof typeof RECORD_TYPES;
export const RECORD_TYPE_KEYS = Object.keys(RECORD_TYPES) as RecordTypeKey[];

export function recordTypeDef(key: string): RecordTypeDef | null {
  return (RECORD_TYPES as Record<string, RecordTypeDef>)[key] ?? null;
}

export function isEmpty(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
}

/** Required fields that are missing in data (including requireOneOf groups). */
export function missingRequired(type: string, data: Record<string, unknown>): string[] {
  const def = recordTypeDef(type);
  if (!def) return [];
  const missing = def.fields.filter((f) => f.required && isEmpty(data[f.key])).map((f) => f.key);
  for (const group of def.requireOneOf ?? []) {
    if (group.every((k) => isEmpty(data[k]))) missing.push(group[0]);
  }
  return [...new Set(missing)];
}
