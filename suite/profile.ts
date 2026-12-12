import { z } from 'zod';

export const workflows = ['pre', 'post_delayed_capture', 'post_immediate_capture'] as const;
export type Workflow = (typeof workflows)[number];

const sourceReference = z.strictObject({
  path: z.string().trim().min(1).max(300),
  locator: z.string().trim().min(1).max(300),
  finding: z.string().trim().min(1).max(500),
});
const workflowEvidence = z.strictObject({
  checkout: sourceReference,
  authorization: sourceReference,
  capture: sourceReference,
  orderState: sourceReference,
  webhooks: sourceReference,
  fulfillment: sourceReference,
  deviceCollectionEntry: sourceReference,
});

export const acceptanceProfile = z.discriminatedUnion('discovery', [
  z.strictObject({
    profileVersion: z.literal(2),
    discovery: z.literal('confirmed'),
    workflows: z
      .array(z.strictObject({ workflow: z.enum(workflows), evidence: workflowEvidence }))
      .min(1)
      .max(workflows.length)
      .refine((entries) => new Set(entries.map((entry) => entry.workflow)).size === entries.length),
  }),
  z.strictObject({
    profileVersion: z.literal(2),
    discovery: z.literal('unresolved'),
    questions: z.array(z.string().trim().min(1).max(500)).min(1).max(20),
  }),
]);
export type AcceptanceProfile = z.infer<typeof acceptanceProfile>;
