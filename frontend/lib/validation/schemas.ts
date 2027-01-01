import { amount, email, enumOf, optionalText, phoneAR, requiredText, uuid, type ValidationResult, type Validator } from './rules';

export type Schema = Validator<Record<string, unknown>>;
type Field = { validator: Validator<unknown>; optional?: boolean };

function schema(fields: Record<string, Field>): Schema {
  return (input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, fields: { form: 'Ingresá datos válidos.' } };
    const source = input as Record<string, unknown>;
    const value: Record<string, unknown> = {};
    const errors: Record<string, string> = {};
    for (const [key, field] of Object.entries(fields)) {
      const result = field.validator(source[key]);
      if (!result.ok) {
        if (!(field.optional && (source[key] === undefined || source[key] === ''))) errors[key] = result.fields.value ?? 'Ingresá un valor válido.';
      } else if (result.value !== undefined) value[key] = result.value;
    }
    return Object.keys(errors).length ? { ok: false, fields: errors } : { ok: true, value };
  };
}

const text = (min: number, max: number) => requiredText(min, max) as Validator<unknown>;
const opt = (max: number) => optionalText(max) as Validator<unknown>;
const optionalPhone = phoneAR as Validator<unknown>;
const mail = email as Validator<unknown>;
const requiredPass: Validator<unknown> = (input) => typeof input === 'string' && input.length > 0
  ? { ok: true, value: input }
  : { ok: false, fields: { value: 'La contraseña es obligatoria.' } };
// Payment credentials only enter through Integraciones, which encrypts them.
const integrationsOnly: Validator<unknown> = (input) => input === undefined
  ? { ok: true, value: undefined }
  : { ok: false, fields: { value: 'Las credenciales se cargan desde Integraciones.' } };
const money = amount as Validator<unknown>;
const storeCategories = enumOf(['Insumos', 'Mantenimiento', 'Salarios', 'Alquiler', 'Servicios', 'Otros'] as const) as Validator<unknown>;
const provider = enumOf(['mercado_pago', 'uala'] as const) as Validator<unknown>;
const environment = enumOf(['production', 'stage'] as const) as Validator<unknown>;
const optionalUuid = (input: unknown): ValidationResult<string | undefined> => input === '' || input === undefined ? { ok: true, value: undefined } : uuid(input);

const employeeProfile = { first_name: { validator: text(1, 100) }, last_name: { validator: text(1, 100) }, assigned_store_id: { validator: optionalUuid, optional: true } };

export const validationSchemas = {
  store: schema({ name: { validator: text(2, 80) }, address: { validator: opt(200), optional: true }, phone: { validator: optionalPhone, optional: true } }),
  employee: schema({ ...employeeProfile, email: { validator: mail } }),
  employeeUpdate: schema(employeeProfile),
  expense: schema({ amount: { validator: money }, category: { validator: storeCategories }, description: { validator: text(1, 500) }, store_id: { validator: optionalUuid, optional: true } }),
  expectedCharge: schema({ amount: { validator: money }, reference: { validator: opt(120), optional: true }, connectionId: { validator: optionalUuid, optional: true } }),
  integrationMercadoPago: schema({ provider: { validator: provider }, storeId: { validator: optionalUuid, optional: true }, label: { validator: opt(120), optional: true }, accessToken: { validator: text(1, 4096) }, webhookSecret: { validator: opt(4096), optional: true } }),
  integrationUala: schema({ provider: { validator: provider }, storeId: { validator: optionalUuid, optional: true }, label: { validator: opt(120), optional: true }, username: { validator: text(1, 255) }, clientId: { validator: text(1, 255) }, clientSecretId: { validator: text(1, 4096) }, environment: { validator: environment } }),
  settings: schema({ name: { validator: text(1, 160) } }),
  login: schema({ email: { validator: mail }, password: { validator: requiredPass } }),
  newBusiness: schema({ name: { validator: text(1, 160) }, mpAccessToken: { validator: integrationsOnly }, mpPublicKey: { validator: integrationsOnly }, ualaClientId: { validator: integrationsOnly }, ualaClientSecret: { validator: integrationsOnly } }),
  clientApp: schema({ name: { validator: text(1, 160) } }),
  clientAppAmount: schema({ deposit_default: { validator: (input) => typeof input === 'number' && Number.isInteger(input) && input >= 1 && input <= 1000000 ? { ok: true, value: input } : { ok: false, fields: { value: 'El monto debe ser un entero entre 1 y 1.000.000.' } } } }),
  clientAppTitle: schema({ item_title: { validator: text(1, 120) } }),
  clientAppFee: schema({ fee_type: { validator: enumOf(['fixed', 'percent'] as const) }, fee_value: { validator: (input) => typeof input === 'number' && Number.isFinite(input) && input >= 0 && input <= 1000000 ? { ok: true, value: input } : { ok: false, fields: { value: 'El valor de comisión debe ser un número entre 0 y 1.000.000.' } } } }),

  clientAppFirebase: schema({ firebase_project_id: { validator: (input) => input === '' || input === undefined || typeof input === 'string' && /^[a-z0-9-]{4,40}$/.test(input) ? { ok: true, value: input || null } : { ok: false, fields: { value: 'El proyecto Firebase no es válido.' } } }, owner_emails: { validator: (input) => Array.isArray(input) && input.length <= 5 && input.every((value) => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) ? { ok: true, value: input.map((value) => (value as string).toLowerCase()) } : { ok: false, fields: { value: 'Ingresá hasta 5 correos válidos.' } } } }),
  adminUserRole: schema({ systemRole: { validator: enumOf(['admin', 'user'] as const) }, businessRole: { validator: enumOf(['owner', 'employee'] as const), optional: true }, business_id: { validator: optionalUuid, optional: true }, assigned_store_id: { validator: optionalUuid, optional: true }, confirmAdmin: { validator: (input) => input === true ? { ok: true, value: true } : { ok: false, fields: { value: 'Confirmación inválida.' } }, optional: true } }),
} satisfies Record<string, Schema>;
