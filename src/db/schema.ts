import { sql, type SQL } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { THEME_TAGS } from "../lib/themes";

/**
 * Column shapes that keep half-filled consent, double sends, and
 * cross-shop links out of the database. Status flags that belong
 * together are one check, not independent booleans.
 */

export const repairOrderSource = pgEnum("repair_order_source", [
  "tekmetric",
  "shopware",
  "manual",
]);

export const smsConsentSource = pgEnum("sms_consent_source", [
  "verbal",
  "written",
  "web_form",
  "import",
]);

export const feedbackChannel = pgEnum("feedback_channel", ["sms", "qr"]);

export const feedbackRequestStatus = pgEnum("feedback_request_status", [
  "scheduled",
  "sending",
  "sent",
  "skipped",
]);

export const feedbackSkipReason = pgEnum("feedback_skip_reason", [
  "no_consent",
  "opted_out",
]);

export const themeTag = pgEnum("theme_tag", [...THEME_TAGS]);

export const reviewSource = pgEnum("review_source", ["google"]);

export const alertKind = pgEnum("alert_kind", ["low_feedback_rating"]);

export const alertSeverity = pgEnum("alert_severity", [
  "info",
  "warning",
  "critical",
]);

function trimmed(column: AnyPgColumn, min: number, max: number): SQL {
  return sql`char_length(btrim(${column})) = char_length(${column}) AND char_length(${column}) BETWEEN ${sql.raw(String(min))} AND ${sql.raw(String(max))}`;
}

export const shops = pgTable(
  "shop",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    timezone: text("timezone").notNull(),
    quietHoursStart: time("quiet_hours_start").notNull(),
    quietHoursEnd: time("quiet_hours_end").notNull(),
    googleReviewUrl: text("google_review_url"),
    ownerContact: text("owner_contact").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("shop_slug_unique").on(table.slug),
    check("shop_name_trimmed", trimmed(table.name, 1, 120)),
    check(
      "shop_slug_format",
      sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`,
    ),
    check(
      "shop_timezone_trimmed",
      trimmed(table.timezone, 1, 64),
    ),
    check(
      "shop_quiet_hours_window",
      sql`${table.quietHoursStart} <> ${table.quietHoursEnd}`,
    ),
    check(
      "shop_google_review_url_https",
      sql`${table.googleReviewUrl} IS NULL OR (char_length(${table.googleReviewUrl}) <= 500 AND ${table.googleReviewUrl} ~ '^https://[^[:space:]]+$')`,
    ),
    check("shop_owner_contact_trimmed", trimmed(table.ownerContact, 3, 200)),
  ],
);

export const customers = pgTable(
  "customer",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    phoneE164: text("phone_e164").notNull(),
    smsConsentAt: timestamp("sms_consent_at", {
      withTimezone: true,
      mode: "date",
    }),
    smsConsentSource: smsConsentSource("sms_consent_source"),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("customer_shop_phone_unique").on(table.shopId, table.phoneE164),
    unique("customer_id_shop_unique").on(table.id, table.shopId),
    index("customer_phone_idx").on(table.phoneE164),
    check("customer_name_trimmed", trimmed(table.name, 1, 120)),
    check(
      "customer_phone_e164",
      sql`${table.phoneE164} ~ '^\\+[1-9][0-9]{7,14}$'`,
    ),
    check(
      "customer_sms_consent_pair",
      sql`(${table.smsConsentAt} IS NULL AND ${table.smsConsentSource} IS NULL) OR (${table.smsConsentAt} IS NOT NULL AND ${table.smsConsentSource} IS NOT NULL)`,
    ),
  ],
);

export const repairOrders = pgTable(
  "repair_order",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id").notNull(),
    externalId: text("external_id").notNull(),
    source: repairOrderSource("source").notNull(),
    serviceDescription: text("service_description").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
    pickedUpAt: timestamp("picked_up_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("repair_order_external_unique").on(
      table.shopId,
      table.source,
      table.externalId,
    ),
    unique("repair_order_id_shop_unique").on(table.id, table.shopId),
    foreignKey({
      name: "repair_order_customer_same_shop_fk",
      columns: [table.customerId, table.shopId],
      foreignColumns: [customers.id, customers.shopId],
    }).onDelete("restrict"),
    check("repair_order_external_id_trimmed", trimmed(table.externalId, 1, 128)),
    check(
      "repair_order_service_trimmed",
      trimmed(table.serviceDescription, 1, 200),
    ),
    check(
      "repair_order_pickup_after_complete",
      sql`${table.pickedUpAt} IS NULL OR ${table.completedAt} IS NULL OR ${table.pickedUpAt} >= ${table.completedAt}`,
    ),
  ],
);

export const feedbackRequests = pgTable(
  "feedback_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    repairOrderId: uuid("repair_order_id").notNull(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "restrict" }),
    status: feedbackRequestStatus("status").notNull(),
    channel: feedbackChannel("channel").notNull(),
    scheduledSendAt: timestamp("scheduled_send_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }),
    claimedAt: timestamp("claimed_at", { withTimezone: true, mode: "date" }),
    messageSid: text("message_sid"),
    skipReason: feedbackSkipReason("skip_reason"),
    token: text("token").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("feedback_request_repair_order_unique").on(table.repairOrderId),
    unique("feedback_request_token_unique").on(table.token),
    unique("feedback_request_id_shop_unique").on(table.id, table.shopId),
    index("feedback_request_due_idx").on(table.status, table.scheduledSendAt),
    foreignKey({
      name: "feedback_request_repair_order_same_shop_fk",
      columns: [table.repairOrderId, table.shopId],
      foreignColumns: [repairOrders.id, repairOrders.shopId],
    }).onDelete("restrict"),
    check(
      "feedback_request_token_format",
      sql`${table.token} ~ '^[A-Za-z0-9_-]{43,128}$'`,
    ),
    check(
      "feedback_request_status_shape",
      sql`(
        ${table.status} = 'scheduled'
        AND ${table.sentAt} IS NULL
        AND ${table.messageSid} IS NULL
        AND ${table.skipReason} IS NULL
        AND ${table.claimedAt} IS NULL
      ) OR (
        ${table.status} = 'sending'
        AND ${table.claimedAt} IS NOT NULL
        AND ${table.sentAt} IS NULL
        AND ${table.messageSid} IS NULL
        AND ${table.skipReason} IS NULL
      ) OR (
        ${table.status} = 'sent'
        AND ${table.claimedAt} IS NOT NULL
        AND ${table.sentAt} IS NOT NULL
        AND ${table.messageSid} IS NOT NULL
        AND char_length(${table.messageSid}) > 0
        AND ${table.skipReason} IS NULL
      ) OR (
        ${table.status} = 'skipped'
        AND ${table.skipReason} IS NOT NULL
        AND ${table.sentAt} IS NULL
        AND ${table.messageSid} IS NULL
        AND ${table.claimedAt} IS NULL
      )`,
    ),
  ],
);

export const feedbackResponses = pgTable(
  "feedback_response",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    feedbackRequestId: uuid("feedback_request_id"),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "restrict" }),
    rating: smallint("rating").notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("feedback_response_one_per_request").on(table.feedbackRequestId),
    foreignKey({
      name: "feedback_response_request_same_shop_fk",
      columns: [table.feedbackRequestId, table.shopId],
      foreignColumns: [feedbackRequests.id, feedbackRequests.shopId],
    }).onDelete("restrict"),
    check(
      "feedback_response_rating_range",
      sql`${table.rating} BETWEEN 1 AND 5`,
    ),
    check(
      "feedback_response_comment_trimmed",
      sql`${table.comment} IS NULL OR (${trimmed(table.comment, 1, 2000)})`,
    ),
  ],
);

export const feedbackResponseThemes = pgTable(
  "feedback_response_theme",
  {
    responseId: uuid("response_id")
      .notNull()
      .references(() => feedbackResponses.id, { onDelete: "cascade" }),
    theme: themeTag("theme").notNull(),
  },
  (table) => [primaryKey({ columns: [table.responseId, table.theme] })],
);

export const reviews = pgTable(
  "review",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "restrict" }),
    source: reviewSource("source").notNull(),
    externalId: text("external_id").notNull(),
    rating: smallint("rating"),
    text: text("text"),
    author: text("author"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull(),
  },
  (table) => [
    unique("review_source_external_unique").on(table.source, table.externalId),
    check("review_external_id_trimmed", trimmed(table.externalId, 1, 128)),
    check(
      "review_rating_range",
      sql`${table.rating} IS NULL OR ${table.rating} BETWEEN 1 AND 5`,
    ),
    check(
      "review_text_length",
      sql`${table.text} IS NULL OR char_length(${table.text}) <= 10000`,
    ),
    check(
      "review_author_trimmed",
      sql`${table.author} IS NULL OR (${trimmed(table.author, 1, 200)})`,
    ),
  ],
);

export const alerts = pgTable(
  "alert",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "restrict" }),
    kind: alertKind("kind").notNull(),
    ref: text("ref").notNull(),
    severity: alertSeverity("severity").notNull(),
    deliveredAt: timestamp("delivered_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("alert_shop_kind_ref_unique").on(table.shopId, table.kind, table.ref),
    check(
      "alert_ref_trimmed",
      trimmed(table.ref, 1, 200),
    ),
  ],
);

export const shopsRelations = relations(shops, ({ many }) => ({
  customers: many(customers),
  repairOrders: many(repairOrders),
  feedbackRequests: many(feedbackRequests),
  feedbackResponses: many(feedbackResponses),
  reviews: many(reviews),
  alerts: many(alerts),
}));

export const customersRelations = relations(customers, ({ one, many }) => ({
  shop: one(shops, { fields: [customers.shopId], references: [shops.id] }),
  repairOrders: many(repairOrders),
}));

export const repairOrdersRelations = relations(repairOrders, ({ one }) => ({
  shop: one(shops, {
    fields: [repairOrders.shopId],
    references: [shops.id],
  }),
  customer: one(customers, {
    fields: [repairOrders.customerId],
    references: [customers.id],
  }),
  feedbackRequest: one(feedbackRequests, {
    fields: [repairOrders.id],
    references: [feedbackRequests.repairOrderId],
  }),
}));

export const feedbackRequestsRelations = relations(
  feedbackRequests,
  ({ one }) => ({
    shop: one(shops, {
      fields: [feedbackRequests.shopId],
      references: [shops.id],
    }),
    repairOrder: one(repairOrders, {
      fields: [feedbackRequests.repairOrderId],
      references: [repairOrders.id],
    }),
    response: one(feedbackResponses, {
      fields: [feedbackRequests.id],
      references: [feedbackResponses.feedbackRequestId],
    }),
  }),
);

export const feedbackResponsesRelations = relations(
  feedbackResponses,
  ({ one, many }) => ({
    shop: one(shops, {
      fields: [feedbackResponses.shopId],
      references: [shops.id],
    }),
    request: one(feedbackRequests, {
      fields: [feedbackResponses.feedbackRequestId],
      references: [feedbackRequests.id],
    }),
    themes: many(feedbackResponseThemes),
  }),
);

export const feedbackResponseThemesRelations = relations(
  feedbackResponseThemes,
  ({ one }) => ({
    response: one(feedbackResponses, {
      fields: [feedbackResponseThemes.responseId],
      references: [feedbackResponses.id],
    }),
  }),
);

export const reviewsRelations = relations(reviews, ({ one }) => ({
  shop: one(shops, { fields: [reviews.shopId], references: [shops.id] }),
}));

export const alertsRelations = relations(alerts, ({ one }) => ({
  shop: one(shops, { fields: [alerts.shopId], references: [shops.id] }),
}));
