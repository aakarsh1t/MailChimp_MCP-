import { MailchimpService, ListOptions } from "../services/mailchimp.js";

type ParamType = "string" | "integer";

interface ParamSpec {
  type: ParamType;
  description: string;
  required?: boolean;
}

interface ActionSpec {
  /** Shown in the tool description so the model can pick the right action. */
  summary: string;
  /** Argument names this action needs on top of the tool's always-required set. */
  requires?: string[];
  run: (service: MailchimpService, args: any) => Promise<unknown>;
}

interface ToolSpec {
  name: string;
  description: string;
  /** Arguments beyond `action`, `count` and `offset`. */
  args?: Record<string, ParamSpec>;
  /** Adds count/offset to the schema. */
  paging?: boolean;
  actions: Record<string, ActionSpec>;
}

const str = (description: string, required = false): ParamSpec => ({
  type: "string",
  description,
  required,
});

const int = (description: string, required = false): ParamSpec => ({
  type: "integer",
  description,
  required,
});

const LIST_ID = str("Audience/list ID, from mailchimp_audiences action=list.");
const CAMPAIGN_ID = str("Campaign ID, from mailchimp_campaigns action=list.");
const WORKFLOW_ID = str("Automation workflow ID, from action=list.");
const STORE_ID = str("Store ID, from mailchimp_stores action=list.", true);
const SUBSCRIBER_HASH = str(
  "MD5 hash of the lowercased member email (Mailchimp also accepts the plain email address)."
);

const opts = (a: any): ListOptions => ({ count: a?.count, offset: a?.offset });

/**
 * Collection responses are trimmed to identifying fields so a 1000-row page
 * cannot flood the model's context. total_items is preserved so the caller can
 * tell when more rows exist and page through them with offset.
 */
const page = <T>(raw: any, key: string, project: (row: T) => unknown) => {
  const rows: T[] = raw?.[key] ?? [];
  return {
    total_items: raw?.total_items ?? rows.length,
    returned: rows.length,
    items: rows.map(project),
  };
};

const TOOLS: ToolSpec[] = [
  {
    name: "mailchimp_account",
    description:
      "Account-level administration: plan and contact details, API health, app authorizations, verified sending domains, batch jobs, connected sites, and the account activity feed.",
    paging: true,
    args: {
      app_id: str("Authorized application ID. For action=authorized_app."),
      domain_name: str("Domain name, e.g. example.com. For action=verified_domain."),
      batch_id: str("Batch operation ID. For action=batch."),
      site_id: str("Connected site foreign ID. For action=connected_site."),
    },
    actions: {
      ping: { summary: "verify the API key works", run: (s) => s.ping() },
      overview: {
        summary: "plan, contact, total subscribers, industry benchmarks",
        run: (s) => s.getAccount(),
      },
      authorized_apps: {
        summary: "apps with access to this account",
        run: (s, a) => s.listAuthorizedApps(opts(a)),
      },
      authorized_app: {
        summary: "one app, needs app_id",
        requires: ["app_id"],
        run: (s, a) => s.getAuthorizedApp(a.app_id),
      },
      verified_domains: {
        summary: "sending domains and their verification state",
        run: (s, a) => s.listVerifiedDomains(opts(a)),
      },
      verified_domain: {
        summary: "one domain, needs domain_name",
        requires: ["domain_name"],
        run: (s, a) => s.getVerifiedDomain(a.domain_name),
      },
      batches: {
        summary: "batch API jobs and status",
        run: (s, a) => s.listBatches(opts(a)),
      },
      batch: {
        summary: "one batch job, needs batch_id",
        requires: ["batch_id"],
        run: (s, a) => s.getBatch(a.batch_id),
      },
      connected_sites: {
        summary: "websites connected to the account",
        run: (s, a) => s.listConnectedSites(opts(a)),
      },
      connected_site: {
        summary: "one site, needs site_id",
        requires: ["site_id"],
        run: (s, a) => s.getConnectedSite(a.site_id),
      },
      chimp_chatter: {
        summary: "recent account-wide activity feed",
        run: (s, a) => s.getChimpChatter(opts(a)),
      },
    },
  },

  {
    name: "mailchimp_search",
    description:
      "Search the account. The fastest way to turn an email address into a subscriber_hash, or a phrase into a campaign_id.",
    args: {
      query: str("Search term: an email address, name, or campaign phrase.", true),
      list_id: str("Optional. Restrict a member search to one audience."),
    },
    actions: {
      members: {
        summary: "find subscribers across all audiences by email or name",
        run: (s, a) => s.searchMembers(a.query, a.list_id),
      },
      campaigns: {
        summary: "find campaigns by title, subject line, or content",
        run: (s, a) => s.searchCampaigns(a.query),
      },
    },
  },

  {
    name: "mailchimp_audiences",
    description:
      "Audiences (lists) and their configuration and health: growth history, daily activity, email client and geographic breakdowns, spam complaints, signup forms, webhooks, and merge fields.",
    paging: true,
    args: {
      list_id: LIST_ID,
      webhook_id: str("Webhook ID. For action=webhook."),
      merge_field_id: int("Merge field ID. For action=merge_field."),
    },
    actions: {
      list: {
        summary: "all audiences with member counts — start here for a list_id",
        run: async (s, a) =>
          page(await s.listLists(opts(a)), "lists", (x: any) => ({
            id: x.id,
            name: x.name,
            member_count: x.stats?.member_count,
            unsubscribe_count: x.stats?.unsubscribe_count,
            date_created: x.date_created,
          })),
      },
      details: {
        summary: "full audience record with complete stats",
        requires: ["list_id"],
        run: (s, a) => s.getList(a.list_id),
      },
      growth_history: {
        summary: "month-by-month subscriber growth",
        requires: ["list_id"],
        run: (s, a) => s.getGrowthHistory(a.list_id, opts(a)),
      },
      activity: {
        summary: "recent daily subs, unsubs, opens, clicks",
        requires: ["list_id"],
        run: (s, a) => s.getActivityFeed(a.list_id, opts(a)),
      },
      client_stats: {
        summary: "which email clients members use",
        requires: ["list_id"],
        run: (s, a) => s.getClientStats(a.list_id),
      },
      location_stats: {
        summary: "geographic distribution of members",
        requires: ["list_id"],
        run: (s, a) => s.getLocationStats(a.list_id),
      },
      abuse_reports: {
        summary: "spam complaints against this audience",
        requires: ["list_id"],
        run: (s, a) => s.listListAbuseReports(a.list_id, opts(a)),
      },
      signup_forms: {
        summary: "configured signup forms",
        requires: ["list_id"],
        run: (s, a) => s.listSignupForms(a.list_id),
      },
      webhooks: {
        summary: "registered webhooks",
        requires: ["list_id"],
        run: (s, a) => s.listWebhooks(a.list_id),
      },
      webhook: {
        summary: "one webhook, needs webhook_id",
        requires: ["list_id", "webhook_id"],
        run: (s, a) => s.getWebhook(a.list_id, a.webhook_id),
      },
      merge_fields: {
        summary: "custom subscriber attributes defined on the audience",
        requires: ["list_id"],
        run: async (s, a) =>
          page(
            await s.listMergeFields(a.list_id, opts(a)),
            "merge_fields",
            (x: any) => ({
              merge_id: x.merge_id ?? x.id,
              tag: x.tag,
              name: x.name,
              type: x.type,
              required: x.required,
            })
          ),
      },
      merge_field: {
        summary: "one merge field, needs merge_field_id",
        requires: ["list_id", "merge_field_id"],
        run: (s, a) => s.getMergeField(a.list_id, a.merge_field_id),
      },
    },
  },

  {
    name: "mailchimp_audience_groups",
    description:
      "Segments, tags, and interest groups within one audience, including which members belong to a segment.",
    paging: true,
    args: {
      list_id: { ...LIST_ID, required: true },
      segment_id: int("Segment or tag ID."),
      category_id: str("Interest category ID."),
      interest_id: str("Interest ID."),
    },
    actions: {
      segments: {
        summary: "all segments and tags with member counts",
        run: async (s, a) =>
          page(
            await s.listSegments(a.list_id, opts(a)),
            "segments",
            (x: any) => ({
              id: x.id,
              name: x.name,
              type: x.type,
              member_count: x.member_count,
              updated_at: x.updated_at,
            })
          ),
      },
      segment: {
        summary: "one segment with its matching conditions, needs segment_id",
        requires: ["segment_id"],
        run: (s, a) => s.getSegment(a.list_id, a.segment_id),
      },
      segment_members: {
        summary: "members inside a segment or tag, needs segment_id",
        requires: ["segment_id"],
        run: async (s, a) =>
          page(
            await s.listSegmentMembers(a.list_id, a.segment_id, opts(a)),
            "members",
            (x: any) => ({
              id: x.id,
              email_address: x.email_address,
              status: x.status,
              last_changed: x.last_changed,
            })
          ),
      },
      interest_categories: {
        summary: "group titles defined on the audience",
        run: (s, a) => s.listInterestCategories(a.list_id, opts(a)),
      },
      interest_category: {
        summary: "one category, needs category_id",
        requires: ["category_id"],
        run: (s, a) => s.getInterestCategory(a.list_id, a.category_id),
      },
      interests: {
        summary: "groups inside a category, needs category_id",
        requires: ["category_id"],
        run: (s, a) => s.listInterests(a.list_id, a.category_id, opts(a)),
      },
      interest: {
        summary: "one group, needs category_id and interest_id",
        requires: ["category_id", "interest_id"],
        run: (s, a) => s.getInterest(a.list_id, a.category_id, a.interest_id),
      },
    },
  },

  {
    name: "mailchimp_members",
    description:
      "Subscribers in one audience and everything recorded about them: profile, tags, engagement history, custom events, staff notes, and goal events.",
    paging: true,
    args: {
      list_id: { ...LIST_ID, required: true },
      subscriber_hash: SUBSCRIBER_HASH,
      note_id: str("Note ID. For action=note."),
    },
    actions: {
      list: {
        summary: "members newest-first; page with count and offset",
        run: async (s, a) =>
          page(await s.listMembers(a.list_id, opts(a)), "members", (x: any) => ({
            id: x.id,
            email_address: x.email_address,
            status: x.status,
            member_rating: x.member_rating,
            timestamp_signup: x.timestamp_signup,
            last_changed: x.last_changed,
          })),
      },
      details: {
        summary: "full profile: merge fields, interests, stats, location, tags",
        requires: ["subscriber_hash"],
        run: (s, a) => s.getMember(a.list_id, a.subscriber_hash),
      },
      tags: {
        summary: "tags applied to the member",
        requires: ["subscriber_hash"],
        run: (s, a) => s.getMemberTags(a.list_id, a.subscriber_hash, opts(a)),
      },
      activity: {
        summary: "last 50 campaign actions",
        requires: ["subscriber_hash"],
        run: (s, a) => s.getMemberActivity(a.list_id, a.subscriber_hash),
      },
      activity_feed: {
        summary: "complete paged activity history across channels",
        requires: ["subscriber_hash"],
        run: (s, a) =>
          s.getMemberActivityFeed(a.list_id, a.subscriber_hash, opts(a)),
      },
      events: {
        summary: "custom events recorded against the member",
        requires: ["subscriber_hash"],
        run: (s, a) => s.getMemberEvents(a.list_id, a.subscriber_hash, opts(a)),
      },
      notes: {
        summary: "staff notes on the member",
        requires: ["subscriber_hash"],
        run: (s, a) => s.listMemberNotes(a.list_id, a.subscriber_hash, opts(a)),
      },
      note: {
        summary: "one note, needs note_id",
        requires: ["subscriber_hash", "note_id"],
        run: (s, a) => s.getMemberNote(a.list_id, a.subscriber_hash, a.note_id),
      },
      goals: {
        summary: "site-activity goal events",
        requires: ["subscriber_hash"],
        run: (s, a) => s.listGoals(a.list_id, a.subscriber_hash),
      },
    },
  },

  {
    name: "mailchimp_campaigns",
    description:
      "Campaigns and their configuration and content. For performance data use mailchimp_reports instead.",
    paging: true,
    args: { campaign_id: CAMPAIGN_ID },
    actions: {
      list: {
        summary: "all campaigns newest-first — start here for a campaign_id",
        run: async (s, a) =>
          page(await s.listCampaigns(opts(a)), "campaigns", (x: any) => ({
            id: x.id,
            title: x.settings?.title,
            subject_line: x.settings?.subject_line,
            type: x.type,
            status: x.status,
            emails_sent: x.emails_sent,
            send_time: x.send_time,
          })),
      },
      details: {
        summary: "full campaign record with settings and recipients",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaign(a.campaign_id),
      },
      content: {
        summary: "rendered HTML and plain-text body",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignContent(a.campaign_id),
      },
      feedback: {
        summary: "internal team comments",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignFeedback(a.campaign_id),
      },
      send_checklist: {
        summary: "what is blocking the campaign from sending",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignSendChecklist(a.campaign_id),
      },
    },
  },

  {
    name: "mailchimp_reports",
    description:
      "Campaign performance analytics: opens, clicks, unsubscribes, bounces, deliverability by domain, geography, per-member activity, and attributed revenue.",
    paging: true,
    args: {
      campaign_id: CAMPAIGN_ID,
      link_id: str("Link ID from action=clicks. For action=link_clickers."),
      subscriber_hash: SUBSCRIBER_HASH,
    },
    actions: {
      list: {
        summary: "performance summary for every sent campaign",
        run: async (s, a) =>
          page(await s.listCampaignReports(opts(a)), "reports", (x: any) => ({
            id: x.id,
            campaign_title: x.campaign_title,
            emails_sent: x.emails_sent,
            open_rate: x.opens?.open_rate,
            click_rate: x.clicks?.click_rate,
            unsubscribed: x.unsubscribed,
            send_time: x.send_time,
          })),
      },
      summary: {
        summary:
          "full report for one campaign: opens, clicks, bounces, forwards, revenue, benchmarks",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignReport(a.campaign_id),
      },
      advice: {
        summary: "Mailchimp's automated performance advice",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignAdvice(a.campaign_id),
      },
      opens: {
        summary: "which members opened, and how often",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignOpenDetails(a.campaign_id, opts(a)),
      },
      clicks: {
        summary: "per-link click totals",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignClicks(a.campaign_id, opts(a)),
      },
      link_clickers: {
        summary: "who clicked one link, needs link_id",
        requires: ["campaign_id", "link_id"],
        run: (s, a) =>
          s.getCampaignLinkClickers(a.campaign_id, a.link_id, opts(a)),
      },
      unsubscribes: {
        summary: "who unsubscribed and why",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignUnsubscribes(a.campaign_id, opts(a)),
      },
      abuse_reports: {
        summary: "spam complaints against the campaign",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignAbuseReports(a.campaign_id),
      },
      sent_to: {
        summary: "every recipient with per-member open and click counts",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignSentTo(a.campaign_id, opts(a)),
      },
      domain_performance: {
        summary: "deliverability broken down by recipient domain",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignDomainPerformance(a.campaign_id),
      },
      locations: {
        summary: "where opens came from geographically",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignLocations(a.campaign_id, opts(a)),
      },
      eepurl: {
        summary: "social sharing and archive-page stats",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignEepurl(a.campaign_id),
      },
      sub_reports: {
        summary: "child reports for an A/B or multivariate campaign",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignSubReports(a.campaign_id),
      },
      email_activity: {
        summary: "per-member action log with timestamps",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignEmailActivity(a.campaign_id, opts(a)),
      },
      subscriber_activity: {
        summary: "one member's action log, needs subscriber_hash",
        requires: ["campaign_id", "subscriber_hash"],
        run: (s, a) =>
          s.getCampaignSubscriberActivity(a.campaign_id, a.subscriber_hash),
      },
      product_activity: {
        summary: "revenue and products attributed to the campaign",
        requires: ["campaign_id"],
        run: (s, a) => s.getCampaignProductActivity(a.campaign_id, opts(a)),
      },
    },
  },

  {
    name: "mailchimp_automations",
    description:
      "Classic automations, their emails, and subscriber queues. Customer journeys are not exposed by the Mailchimp API.",
    paging: true,
    args: {
      workflow_id: WORKFLOW_ID,
      email_id: str("Automation email ID, from action=emails."),
      subscriber_hash: SUBSCRIBER_HASH,
    },
    actions: {
      list: {
        summary: "all automations — start here for a workflow_id",
        run: async (s, a) =>
          page(await s.listAutomations(opts(a)), "automations", (x: any) => ({
            id: x.id,
            title: x.settings?.title ?? x.name,
            status: x.status,
            type: x.trigger_settings?.workflow_type ?? x.type,
            create_time: x.create_time,
          })),
      },
      details: {
        summary: "full automation record including its report_summary",
        requires: ["workflow_id"],
        run: (s, a) => s.getAutomation(a.workflow_id),
      },
      emails: {
        summary: "emails in the automation, in send order",
        requires: ["workflow_id"],
        run: async (s, a) =>
          page(
            await s.listAutomationEmails(a.workflow_id),
            "emails",
            (x: any) => ({
              id: x.id,
              position: x.position,
              status: x.status,
              subject_line: x.settings?.subject_line,
              emails_sent: x.emails_sent,
            })
          ),
      },
      email: {
        summary: "one automation email, needs email_id",
        requires: ["workflow_id", "email_id"],
        run: (s, a) => s.getAutomationEmail(a.workflow_id, a.email_id),
      },
      queue: {
        summary: "subscribers queued for an email, needs email_id",
        requires: ["workflow_id", "email_id"],
        run: async (s, a) =>
          page(
            await s.getAutomationQueue(a.workflow_id, a.email_id, opts(a)),
            "queue",
            (x: any) => ({
              id: x.id,
              email_address: x.email_address,
              next_send: x.next_send,
              list_id: x.list_id,
            })
          ),
      },
      queue_subscriber: {
        summary: "one queued subscriber, needs email_id and subscriber_hash",
        requires: ["workflow_id", "email_id", "subscriber_hash"],
        run: (s, a) =>
          s.getAutomationQueueSubscriber(
            a.workflow_id,
            a.email_id,
            a.subscriber_hash
          ),
      },
      removed_subscribers: {
        summary: "subscribers removed from the workflow",
        requires: ["workflow_id"],
        run: (s, a) => s.listAutomationRemovedSubscribers(a.workflow_id, opts(a)),
      },
    },
  },

  {
    name: "mailchimp_templates",
    description: "Email templates available on the account.",
    paging: true,
    args: { template_id: int("Template ID, from action=list.") },
    actions: {
      list: {
        summary: "all templates",
        run: async (s, a) =>
          page(await s.listTemplates(opts(a)), "templates", (x: any) => ({
            id: x.id,
            name: x.name,
            type: x.type,
            category: x.category,
            date_created: x.date_created,
            active: x.active,
          })),
      },
      details: {
        summary: "full template record",
        requires: ["template_id"],
        run: (s, a) => s.getTemplate(a.template_id),
      },
      default_content: {
        summary: "the template's default section content",
        requires: ["template_id"],
        run: (s, a) => s.getTemplateDefaultContent(a.template_id),
      },
    },
  },

  {
    name: "mailchimp_files",
    description:
      "File Manager assets and folders, plus campaign folders used to organize campaigns.",
    paging: true,
    args: {
      file_id: str("File ID. For action=file."),
      folder_id: str("Folder ID. For action=folder or action=campaign_folder."),
    },
    actions: {
      files: {
        summary: "files stored in the File Manager",
        run: async (s, a) =>
          page(await s.listFiles(opts(a)), "files", (x: any) => ({
            id: x.id,
            name: x.name,
            type: x.type,
            size: x.size,
            full_size_url: x.full_size_url,
            created_at: x.created_at,
          })),
      },
      file: {
        summary: "one file, needs file_id",
        requires: ["file_id"],
        run: (s, a) => s.getFile(a.file_id),
      },
      folders: {
        summary: "File Manager folders",
        run: (s, a) => s.listFileFolders(opts(a)),
      },
      folder: {
        summary: "one File Manager folder, needs folder_id",
        requires: ["folder_id"],
        run: (s, a) => s.getFileFolder(a.folder_id),
      },
      campaign_folders: {
        summary: "folders that organize campaigns",
        run: async (s, a) =>
          page(await s.listFolders(opts(a)), "folders", (x: any) => ({
            id: x.id,
            name: x.name,
            count: x.count,
          })),
      },
      campaign_folder: {
        summary: "one campaign folder, needs folder_id",
        requires: ["folder_id"],
        run: (s, a) => s.getFolder(a.folder_id),
      },
    },
  },

  {
    name: "mailchimp_landing_pages",
    description: "Landing pages and their published content.",
    paging: true,
    args: { page_id: str("Landing page ID, from action=list.") },
    actions: {
      list: {
        summary: "all landing pages with status and URL",
        run: async (s, a) =>
          page(
            await s.listLandingPages(opts(a)),
            "landing_pages",
            (x: any) => ({
              id: x.id,
              name: x.name,
              title: x.title,
              status: x.status,
              url: x.url,
              published_at: x.published_at,
            })
          ),
      },
      details: {
        summary: "full landing page record",
        requires: ["page_id"],
        run: (s, a) => s.getLandingPage(a.page_id),
      },
      content: {
        summary: "rendered HTML of the page",
        requires: ["page_id"],
        run: (s, a) => s.getLandingPageContent(a.page_id),
      },
    },
  },

  {
    name: "mailchimp_conversations",
    description: "Inbound replies from subscribers, tracked as conversations.",
    paging: true,
    args: { conversation_id: str("Conversation ID, from action=list.") },
    actions: {
      list: {
        summary: "all conversations",
        run: async (s, a) =>
          page(
            await s.listConversations(opts(a)),
            "conversations",
            (x: any) => ({
              id: x.id,
              subject: x.subject,
              from_email: x.from_email,
              unread_messages: x.unread_messages,
              last_message_sent: x.last_message_sent,
            })
          ),
      },
      details: {
        summary: "full conversation record",
        requires: ["conversation_id"],
        run: (s, a) => s.getConversation(a.conversation_id),
      },
      messages: {
        summary: "all messages in the conversation",
        requires: ["conversation_id"],
        run: (s, a) => s.listConversationMessages(a.conversation_id),
      },
    },
  },

  {
    name: "mailchimp_stores",
    description:
      "Connected e-commerce stores, and orders across every store. Start here for a store_id.",
    paging: true,
    args: { store_id: str("Store ID. For action=details.") },
    actions: {
      list: {
        summary: "all connected stores",
        run: async (s, a) =>
          page(await s.listStores(opts(a)), "stores", (x: any) => ({
            id: x.id,
            name: x.name,
            platform: x.platform,
            domain: x.domain,
            currency_code: x.currency_code,
            list_id: x.list_id,
          })),
      },
      details: {
        summary: "full store record, needs store_id",
        requires: ["store_id"],
        run: (s, a) => s.getStore(a.store_id),
      },
      all_orders: {
        summary: "orders across every store on the account",
        run: (s, a) => s.listAllOrders(opts(a)),
      },
    },
  },

  {
    name: "mailchimp_products",
    description: "Product catalog and variants for one e-commerce store.",
    paging: true,
    args: {
      store_id: STORE_ID,
      product_id: str("Product ID, from action=list."),
      variant_id: str("Variant ID. For action=variant."),
    },
    actions: {
      list: {
        summary: "products in the store",
        run: async (s, a) =>
          page(
            await s.listProducts(a.store_id, opts(a)),
            "products",
            (x: any) => ({
              id: x.id,
              title: x.title,
              type: x.type,
              vendor: x.vendor,
              variant_count: x.variants?.length,
            })
          ),
      },
      details: {
        summary: "full product record with all variants, needs product_id",
        requires: ["product_id"],
        run: (s, a) => s.getProduct(a.store_id, a.product_id),
      },
      variants: {
        summary: "variants of one product, needs product_id",
        requires: ["product_id"],
        run: (s, a) => s.listProductVariants(a.store_id, a.product_id, opts(a)),
      },
      variant: {
        summary: "one variant, needs product_id and variant_id",
        requires: ["product_id", "variant_id"],
        run: (s, a) =>
          s.getProductVariant(a.store_id, a.product_id, a.variant_id),
      },
    },
  },

  {
    name: "mailchimp_orders",
    description:
      "Orders and line items for one store, including the campaign each order is attributed to.",
    paging: true,
    args: { store_id: STORE_ID, order_id: str("Order ID, from action=list.") },
    actions: {
      list: {
        summary: "orders in the store with totals and attribution",
        run: async (s, a) =>
          page(await s.listOrders(a.store_id, opts(a)), "orders", (x: any) => ({
            id: x.id,
            customer_email: x.customer?.email_address,
            order_total: x.order_total,
            currency_code: x.currency_code,
            financial_status: x.financial_status,
            campaign_id: x.campaign_id,
            processed_at_foreign: x.processed_at_foreign,
          })),
      },
      details: {
        summary: "full order record with line items, needs order_id",
        requires: ["order_id"],
        run: (s, a) => s.getOrder(a.store_id, a.order_id),
      },
      lines: {
        summary: "line items only, needs order_id",
        requires: ["order_id"],
        run: (s, a) => s.getOrderLines(a.store_id, a.order_id, opts(a)),
      },
    },
  },

  {
    name: "mailchimp_customers",
    description:
      "E-commerce customers for one store, with order counts and lifetime spend.",
    paging: true,
    args: {
      store_id: STORE_ID,
      customer_id: str("Customer ID, from action=list."),
    },
    actions: {
      list: {
        summary: "customers with orders_count and total_spent",
        run: async (s, a) =>
          page(
            await s.listCustomers(a.store_id, opts(a)),
            "customers",
            (x: any) => ({
              id: x.id,
              email_address: x.email_address,
              opt_in_status: x.opt_in_status,
              orders_count: x.orders_count,
              total_spent: x.total_spent,
            })
          ),
      },
      details: {
        summary: "full customer record, needs customer_id",
        requires: ["customer_id"],
        run: (s, a) => s.getCustomer(a.store_id, a.customer_id),
      },
    },
  },

  {
    name: "mailchimp_carts",
    description:
      "Abandoned and active shopping carts for one store, for abandoned-cart analysis.",
    paging: true,
    args: { store_id: STORE_ID, cart_id: str("Cart ID, from action=list.") },
    actions: {
      list: {
        summary: "carts in the store",
        run: (s, a) => s.listCarts(a.store_id, opts(a)),
      },
      details: {
        summary: "full cart record, needs cart_id",
        requires: ["cart_id"],
        run: (s, a) => s.getCart(a.store_id, a.cart_id),
      },
      lines: {
        summary: "line items in the cart, needs cart_id",
        requires: ["cart_id"],
        run: (s, a) => s.getCartLines(a.store_id, a.cart_id, opts(a)),
      },
    },
  },

  {
    name: "mailchimp_promos",
    description: "Promotion rules and their promo codes for one store.",
    paging: true,
    args: {
      store_id: STORE_ID,
      promo_rule_id: str("Promo rule ID, from action=rules."),
      promo_code_id: str("Promo code ID. For action=code."),
    },
    actions: {
      rules: {
        summary: "promotion rules in the store",
        run: (s, a) => s.listPromoRules(a.store_id, opts(a)),
      },
      rule: {
        summary: "one rule, needs promo_rule_id",
        requires: ["promo_rule_id"],
        run: (s, a) => s.getPromoRule(a.store_id, a.promo_rule_id),
      },
      codes: {
        summary: "codes under a rule, needs promo_rule_id",
        requires: ["promo_rule_id"],
        run: (s, a) => s.listPromoCodes(a.store_id, a.promo_rule_id, opts(a)),
      },
      code: {
        summary: "one code, needs promo_rule_id and promo_code_id",
        requires: ["promo_rule_id", "promo_code_id"],
        run: (s, a) =>
          s.getPromoCode(a.store_id, a.promo_rule_id, a.promo_code_id),
      },
    },
  },
];

const PAGING_PROPS = {
  count: {
    type: "integer",
    description: "Maximum items to return, 1-1000. Defaults to 1000.",
  },
  offset: {
    type: "integer",
    description:
      "Items to skip. Combine with count to page beyond the first 1000.",
  },
};

/** Fold each action's summary into the description so the model can choose one. */
const describe = (tool: ToolSpec): string => {
  const actions = Object.entries(tool.actions)
    .map(([name, spec]) => `${name} (${spec.summary})`)
    .join("; ");
  return `${tool.description} Set action to one of: ${actions}.`;
};

export const getToolDefinitions = () =>
  TOOLS.map((tool) => ({
    name: tool.name,
    description: describe(tool),
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: Object.keys(tool.actions),
          description: "Which data to retrieve. See the tool description.",
        },
        ...Object.fromEntries(
          Object.entries(tool.args ?? {}).map(([key, spec]) => [
            key,
            { type: spec.type, description: spec.description },
          ])
        ),
        ...(tool.paging ? PAGING_PROPS : {}),
      },
      required: [
        "action",
        ...Object.entries(tool.args ?? {})
          .filter(([, spec]) => spec.required)
          .map(([key]) => key),
      ],
    },
  }));

export const handleToolCall = async (
  service: MailchimpService,
  name: string,
  args: any
) => {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);

  const action = args?.action;
  const spec = action ? tool.actions[action] : undefined;
  if (!spec) {
    throw new Error(
      `${name}: unknown action ${JSON.stringify(action ?? null)}. Valid actions: ${Object.keys(
        tool.actions
      ).join(", ")}.`
    );
  }

  const alwaysRequired = Object.entries(tool.args ?? {})
    .filter(([, argSpec]) => argSpec.required)
    .map(([key]) => key);

  const missing = [...new Set([...alwaysRequired, ...(spec.requires ?? [])])]
    .filter((key) => args?.[key] === undefined || args?.[key] === null || args?.[key] === "");

  if (missing.length) {
    throw new Error(
      `${name} action=${action} requires: ${missing.join(", ")}.`
    );
  }

  const result = await spec.run(service, args ?? {});

  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
  };
};
