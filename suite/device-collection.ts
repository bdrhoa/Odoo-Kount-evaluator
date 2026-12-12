import { z } from 'zod';
import type { DeviceCollectionCase } from './contract.js';

const id = z
  .string()
  .min(1)
  .max(256)
  .refine((value) => value === value.trim())
  .nullable();
const deviceEvidence = z.discriminatedUnion('status', [
  z.object({ status: z.enum(['blocked', 'not_implemented', 'unverified']) }),
  z.object({
    status: z.literal('observed'),
    origin: z.enum(['browser_sandbox', 'reference']),
    sessions: z
      .array(
        z.object({
          collection: z.enum(['completed', 'missing', 'failed']),
          browserId: id,
          handoffId: id,
          evaluationId: id,
          evaluationSent: z.boolean(),
          completedBeforeEvaluation: z.boolean(),
          evaluationOrderId: id,
          deviceOrderId: id,
          providerDeviceAttached: z.boolean(),
          handledSafely: z.boolean(),
        }),
      )
      .max(2),
  }),
]);

export function assessDeviceCollection(
  scenario: DeviceCollectionCase,
  input: unknown,
  mode: 'merchant' | 'reference',
) {
  const evidence = deviceEvidence.safeParse(input);
  if (!evidence.success) return { status: 'failed', reason: 'invalid_device_evidence' } as const;
  const observed = evidence.data;
  if (observed.status === 'not_implemented')
    return { status: 'failed', reason: 'device_collection_not_implemented' } as const;
  if (observed.status === 'blocked')
    return { status: 'blocked', reason: 'device_verification_blocked' } as const;
  if (
    observed.status !== 'observed' ||
    (mode === 'merchant' && observed.origin !== 'browser_sandbox')
  )
    return { status: 'unverified', reason: 'browser_evidence_required' } as const;

  const { sessions } = observed;
  const passed =
    scenario === 'success'
      ? sessions.length === 2 &&
        sessions[0]?.browserId !== sessions[1]?.browserId &&
        sessions[0]?.evaluationOrderId !== sessions[1]?.evaluationOrderId &&
        sessions.every(
          (session) =>
            session.collection === 'completed' &&
            session.browserId !== null &&
            session.browserId === session.handoffId &&
            session.browserId === session.evaluationId &&
            session.evaluationSent &&
            session.completedBeforeEvaluation &&
            session.evaluationOrderId !== null &&
            session.evaluationOrderId === session.deviceOrderId &&
            session.providerDeviceAttached,
        )
      : sessions.length === 1 &&
        sessions.every(
          (session) =>
            session.collection === scenario &&
            session.evaluationId === null &&
            !session.completedBeforeEvaluation &&
            !session.providerDeviceAttached &&
            session.handledSafely,
        );
  return passed
    ? ({ status: 'passed' } as const)
    : ({ status: 'failed', reason: 'device_evidence_mismatch' } as const);
}
