import { z } from "zod";

import { requireSystemCodeAdmin } from "./code-gate";
import { getCommonResultJson } from "./write-client";

const eventTypeSchema = z.object({
  code: z.string(),
  category: z.string(),
  description: z.string(),
  system_required: z.boolean(),
  default_enabled: z.boolean(),
});

export async function listNotificationEventTypes(headers: Headers): Promise<{
  readonly eventTypes: readonly {
    code: string;
    category: string;
    description: string;
    systemRequired: boolean;
    defaultEnabled: boolean;
  }[];
}> {
  await requireSystemCodeAdmin(headers);
  const result = await getCommonResultJson("/api/v1/admin/notification-event-types", z.object({
    event_types: z.array(eventTypeSchema),
  }), { headers });
  return {
    eventTypes: result.event_types.map(item => ({
      code: item.code,
      category: item.category,
      description: item.description,
      systemRequired: item.system_required,
      defaultEnabled: item.default_enabled,
    })),
  };
}
