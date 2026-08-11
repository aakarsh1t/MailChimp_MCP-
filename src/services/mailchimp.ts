import fetch from "node-fetch";
import {
  MailchimpAccount,
  MailchimpAutomation,
  MailchimpAutomationEmail,
  MailchimpAutomationQueue,
  MailchimpCampaign,
  MailchimpCampaignReport,
  MailchimpConversation,
  MailchimpFile,
  MailchimpFolder,
  MailchimpLandingPage,
  MailchimpList,
  MailchimpMember,
  MailchimpMergeField,
  MailchimpOrder,
  MailchimpProduct,
  MailchimpSegment,
  MailchimpStore,
  MailchimpTemplate,
} from "../types/index.js";

export interface ListOptions {
  count?: number;
  offset?: number;
}

type Query = Record<string, string | number | undefined>;

/** Mailchimp caps page size at 1000 items per request. */
const MAX_COUNT = 1000;

/** Encode caller-supplied values before they become URL path segments. */
const seg = (value: string | number): string => encodeURIComponent(String(value));

export class MailchimpService {
  private readonly apiKey: string;
  private readonly dataCenter: string;
  private readonly baseUrl: string;

  constructor(apiKey: string) {
    const key = (apiKey ?? "").trim();
    const dash = key.lastIndexOf("-");
    const dc = dash === -1 ? "" : key.slice(dash + 1);

    // Every Mailchimp key ends in its data center (e.g. "-us14"), which is also
    // the API hostname. Without it we would silently build an unreachable URL.
    if (!/^[a-z]+\d+$/i.test(dc)) {
      throw new Error(
        "Invalid MAILCHIMP_API_KEY: expected a key ending in a data-center suffix such as '-us14'."
      );
    }

    this.apiKey = key;
    this.dataCenter = dc.toLowerCase();
    this.baseUrl = `https://${this.dataCenter}.api.mailchimp.com/3.0`;
  }

  private buildUrl(endpoint: string, query?: Query): string {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null && value !== "") {
        params.append(name, String(value));
      }
    }
    const qs = params.toString();
    return `${this.baseUrl}${endpoint}${qs ? `?${qs}` : ""}`;
  }

  private async request<T = any>(endpoint: string, query?: Query): Promise<T> {
    const auth = Buffer.from(`anystring:${this.apiKey}`).toString("base64");

    const response = await fetch(this.buildUrl(endpoint, query), {
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      const error = new Error(
        `Mailchimp API Error: ${response.status} ${response.statusText} - ${errorText}`
      ) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }

    return (await response.json()) as T;
  }

  /**
   * Paged read. Only a subset of Mailchimp collections accept sort_field, so a
   * sort that the endpoint rejects falls back to an unsorted page rather than
   * failing the whole call.
   */
  private async list<T = any>(
    endpoint: string,
    opts: ListOptions = {},
    sortField?: string,
    sortDir: "ASC" | "DESC" = "DESC"
  ): Promise<T> {
    const paging: Query = {
      count: Math.min(Math.max(opts.count ?? MAX_COUNT, 1), MAX_COUNT),
      offset: Math.max(opts.offset ?? 0, 0),
    };

    if (!sortField) return this.request<T>(endpoint, paging);

    try {
      return await this.request<T>(endpoint, {
        ...paging,
        sort_field: sortField,
        sort_dir: sortDir,
      });
    } catch (error: any) {
      if (error?.status === 400) return this.request<T>(endpoint, paging);
      throw error;
    }
  }

  // ---------------------------------------------------------------- Account

  async ping(): Promise<any> {
    return this.request("/ping");
  }

  async getAccount(): Promise<MailchimpAccount> {
    return this.request("/");
  }

  async listAuthorizedApps(opts?: ListOptions): Promise<any> {
    return this.list("/authorized-apps", opts);
  }

  async getAuthorizedApp(appId: string): Promise<any> {
    return this.request(`/authorized-apps/${seg(appId)}`);
  }

  async listVerifiedDomains(opts?: ListOptions): Promise<any> {
    return this.list("/verified-domains", opts);
  }

  async getVerifiedDomain(domainName: string): Promise<any> {
    return this.request(`/verified-domains/${seg(domainName)}`);
  }

  async listBatches(opts?: ListOptions): Promise<any> {
    return this.list("/batches", opts);
  }

  async getBatch(batchId: string): Promise<any> {
    return this.request(`/batches/${seg(batchId)}`);
  }

  async listConnectedSites(opts?: ListOptions): Promise<any> {
    return this.list("/connected-sites", opts);
  }

  async getConnectedSite(siteId: string): Promise<any> {
    return this.request(`/connected-sites/${seg(siteId)}`);
  }

  async getChimpChatter(opts?: ListOptions): Promise<any> {
    return this.list("/activity-feed/chimp-chatter", opts);
  }

  // ----------------------------------------------------------------- Search

  async searchMembers(query: string, listId?: string): Promise<any> {
    return this.request("/search-members", { query, list_id: listId });
  }

  async searchCampaigns(query: string): Promise<any> {
    return this.request("/search-campaigns", { query });
  }

  // ------------------------------------------------------------ Automations

  async listAutomations(opts?: ListOptions): Promise<{
    automations: MailchimpAutomation[];
    total_items?: number;
  }> {
    return this.list("/automations", opts, "create_time", "DESC");
  }

  async getAutomation(workflowId: string): Promise<MailchimpAutomation> {
    return this.request(`/automations/${seg(workflowId)}`);
  }

  async listAutomationEmails(workflowId: string): Promise<{
    emails: MailchimpAutomationEmail[];
    total_items?: number;
  }> {
    return this.request(`/automations/${seg(workflowId)}/emails`);
  }

  async getAutomationEmail(
    workflowId: string,
    emailId: string
  ): Promise<MailchimpAutomationEmail> {
    return this.request(
      `/automations/${seg(workflowId)}/emails/${seg(emailId)}`
    );
  }

  /**
   * The queue endpoint keys its rows under `queue`, not `subscribers`.
   */
  async getAutomationQueue(
    workflowId: string,
    emailId: string,
    opts?: ListOptions
  ): Promise<{ queue: MailchimpAutomationQueue[]; total_items?: number }> {
    return this.list(
      `/automations/${seg(workflowId)}/emails/${seg(emailId)}/queue`,
      opts
    );
  }

  async getAutomationQueueSubscriber(
    workflowId: string,
    emailId: string,
    subscriberHash: string
  ): Promise<MailchimpAutomationQueue> {
    return this.request(
      `/automations/${seg(workflowId)}/emails/${seg(emailId)}/queue/${seg(
        subscriberHash
      )}`
    );
  }

  async listAutomationRemovedSubscribers(
    workflowId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/automations/${seg(workflowId)}/removed-subscribers`,
      opts
    );
  }

  // ------------------------------------------------------- Lists / audiences

  async listLists(opts?: ListOptions): Promise<{
    lists: MailchimpList[];
    total_items?: number;
  }> {
    return this.list("/lists", opts, "date_created", "DESC");
  }

  async getList(listId: string): Promise<MailchimpList> {
    return this.request(`/lists/${seg(listId)}`);
  }

  async getGrowthHistory(listId: string, opts?: ListOptions): Promise<any> {
    return this.list(`/lists/${seg(listId)}/growth-history`, opts);
  }

  async getActivityFeed(listId: string, opts?: ListOptions): Promise<any> {
    return this.list(`/lists/${seg(listId)}/activity`, opts);
  }

  async getClientStats(listId: string): Promise<any> {
    return this.request(`/lists/${seg(listId)}/clients`);
  }

  async getLocationStats(listId: string): Promise<any> {
    return this.request(`/lists/${seg(listId)}/locations`);
  }

  async listListAbuseReports(listId: string, opts?: ListOptions): Promise<any> {
    return this.list(`/lists/${seg(listId)}/abuse-reports`, opts);
  }

  async listSignupForms(listId: string): Promise<any> {
    return this.request(`/lists/${seg(listId)}/signup-forms`);
  }

  async listWebhooks(listId: string): Promise<any> {
    return this.request(`/lists/${seg(listId)}/webhooks`);
  }

  async getWebhook(listId: string, webhookId: string): Promise<any> {
    return this.request(`/lists/${seg(listId)}/webhooks/${seg(webhookId)}`);
  }

  async listMergeFields(
    listId: string,
    opts?: ListOptions
  ): Promise<{ merge_fields: MailchimpMergeField[]; total_items?: number }> {
    return this.list(`/lists/${seg(listId)}/merge-fields`, opts);
  }

  async getMergeField(
    listId: string,
    mergeFieldId: number
  ): Promise<MailchimpMergeField> {
    return this.request(
      `/lists/${seg(listId)}/merge-fields/${seg(mergeFieldId)}`
    );
  }

  async listInterestCategories(
    listId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(`/lists/${seg(listId)}/interest-categories`, opts);
  }

  async getInterestCategory(listId: string, categoryId: string): Promise<any> {
    return this.request(
      `/lists/${seg(listId)}/interest-categories/${seg(categoryId)}`
    );
  }

  async listInterests(
    listId: string,
    categoryId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/lists/${seg(listId)}/interest-categories/${seg(categoryId)}/interests`,
      opts
    );
  }

  async getInterest(
    listId: string,
    categoryId: string,
    interestId: string
  ): Promise<any> {
    return this.request(
      `/lists/${seg(listId)}/interest-categories/${seg(
        categoryId
      )}/interests/${seg(interestId)}`
    );
  }

  async listSegments(
    listId: string,
    opts?: ListOptions
  ): Promise<{ segments: MailchimpSegment[]; total_items?: number }> {
    return this.list(`/lists/${seg(listId)}/segments`, opts);
  }

  async getSegment(listId: string, segmentId: number): Promise<MailchimpSegment> {
    return this.request(`/lists/${seg(listId)}/segments/${seg(segmentId)}`);
  }

  async listSegmentMembers(
    listId: string,
    segmentId: number,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/lists/${seg(listId)}/segments/${seg(segmentId)}/members`,
      opts
    );
  }

  // --------------------------------------------------------------- Members

  async listMembers(
    listId: string,
    opts?: ListOptions
  ): Promise<{ members: MailchimpMember[]; total_items?: number }> {
    return this.list(
      `/lists/${seg(listId)}/members`,
      opts,
      "timestamp_signup",
      "DESC"
    );
  }

  async getMember(
    listId: string,
    subscriberHash: string
  ): Promise<MailchimpMember> {
    return this.request(
      `/lists/${seg(listId)}/members/${seg(subscriberHash)}`
    );
  }

  async getMemberTags(
    listId: string,
    subscriberHash: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/lists/${seg(listId)}/members/${seg(subscriberHash)}/tags`,
      opts
    );
  }

  async getMemberActivity(
    listId: string,
    subscriberHash: string
  ): Promise<any> {
    return this.request(
      `/lists/${seg(listId)}/members/${seg(subscriberHash)}/activity`
    );
  }

  async getMemberActivityFeed(
    listId: string,
    subscriberHash: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/lists/${seg(listId)}/members/${seg(subscriberHash)}/activity-feed`,
      opts
    );
  }

  async getMemberEvents(
    listId: string,
    subscriberHash: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/lists/${seg(listId)}/members/${seg(subscriberHash)}/events`,
      opts
    );
  }

  async listMemberNotes(
    listId: string,
    subscriberHash: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/lists/${seg(listId)}/members/${seg(subscriberHash)}/notes`,
      opts
    );
  }

  async getMemberNote(
    listId: string,
    subscriberHash: string,
    noteId: string
  ): Promise<any> {
    return this.request(
      `/lists/${seg(listId)}/members/${seg(subscriberHash)}/notes/${seg(noteId)}`
    );
  }

  async listGoals(listId: string, subscriberHash: string): Promise<any> {
    return this.request(
      `/lists/${seg(listId)}/members/${seg(subscriberHash)}/goals`
    );
  }

  // ------------------------------------------------------------- Campaigns

  async listCampaigns(opts?: ListOptions): Promise<{
    campaigns: MailchimpCampaign[];
    total_items?: number;
  }> {
    return this.list("/campaigns", opts, "create_time", "DESC");
  }

  async getCampaign(campaignId: string): Promise<MailchimpCampaign> {
    return this.request(`/campaigns/${seg(campaignId)}`);
  }

  async getCampaignContent(campaignId: string): Promise<any> {
    return this.request(`/campaigns/${seg(campaignId)}/content`);
  }

  async getCampaignFeedback(campaignId: string): Promise<any> {
    return this.request(`/campaigns/${seg(campaignId)}/feedback`);
  }

  async getCampaignSendChecklist(campaignId: string): Promise<any> {
    return this.request(`/campaigns/${seg(campaignId)}/send-checklist`);
  }

  // --------------------------------------------------------------- Reports

  async listCampaignReports(opts?: ListOptions): Promise<{
    reports: MailchimpCampaignReport[];
    total_items?: number;
  }> {
    return this.list("/reports", opts, "send_time", "DESC");
  }

  async getCampaignReport(
    campaignId: string
  ): Promise<MailchimpCampaignReport> {
    return this.request(`/reports/${seg(campaignId)}`);
  }

  async getCampaignAdvice(campaignId: string): Promise<any> {
    return this.request(`/reports/${seg(campaignId)}/advice`);
  }

  async getCampaignOpenDetails(
    campaignId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(`/reports/${seg(campaignId)}/open-details`, opts);
  }

  async getCampaignClicks(
    campaignId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(`/reports/${seg(campaignId)}/click-details`, opts);
  }

  async getCampaignLinkClickers(
    campaignId: string,
    linkId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/reports/${seg(campaignId)}/click-details/${seg(linkId)}/members`,
      opts
    );
  }

  async getCampaignUnsubscribes(
    campaignId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(`/reports/${seg(campaignId)}/unsubscribed`, opts);
  }

  async getCampaignAbuseReports(campaignId: string): Promise<any> {
    return this.request(`/reports/${seg(campaignId)}/abuse-reports`);
  }

  async getCampaignSentTo(
    campaignId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(`/reports/${seg(campaignId)}/sent-to`, opts);
  }

  async getCampaignDomainPerformance(campaignId: string): Promise<any> {
    return this.request(`/reports/${seg(campaignId)}/domain-performance`);
  }

  async getCampaignLocations(
    campaignId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(`/reports/${seg(campaignId)}/locations`, opts);
  }

  async getCampaignEepurl(campaignId: string): Promise<any> {
    return this.request(`/reports/${seg(campaignId)}/eepurl`);
  }

  async getCampaignSubReports(campaignId: string): Promise<any> {
    return this.request(`/reports/${seg(campaignId)}/sub-reports`);
  }

  async getCampaignEmailActivity(
    campaignId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(`/reports/${seg(campaignId)}/email-activity`, opts);
  }

  async getCampaignSubscriberActivity(
    campaignId: string,
    subscriberHash: string
  ): Promise<any> {
    return this.request(
      `/reports/${seg(campaignId)}/email-activity/${seg(subscriberHash)}`
    );
  }

  async getCampaignProductActivity(
    campaignId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/reports/${seg(campaignId)}/ecommerce-product-activity`,
      opts
    );
  }

  // ------------------------------------------------------------- Templates

  async listTemplates(opts?: ListOptions): Promise<{
    templates: MailchimpTemplate[];
    total_items?: number;
  }> {
    return this.list("/templates", opts, "date_created", "DESC");
  }

  async getTemplate(templateId: number): Promise<MailchimpTemplate> {
    return this.request(`/templates/${seg(templateId)}`);
  }

  async getTemplateDefaultContent(templateId: number): Promise<any> {
    return this.request(`/templates/${seg(templateId)}/default-content`);
  }

  // --------------------------------------------------- Folders / file store

  async listFolders(opts?: ListOptions): Promise<{
    folders: MailchimpFolder[];
    total_items?: number;
  }> {
    return this.list("/campaign-folders", opts);
  }

  async getFolder(folderId: string): Promise<MailchimpFolder> {
    return this.request(`/campaign-folders/${seg(folderId)}`);
  }

  async listFiles(opts?: ListOptions): Promise<{
    files: MailchimpFile[];
    total_items?: number;
  }> {
    return this.list("/file-manager/files", opts);
  }

  async getFile(fileId: string): Promise<MailchimpFile> {
    return this.request(`/file-manager/files/${seg(fileId)}`);
  }

  async listFileFolders(opts?: ListOptions): Promise<any> {
    return this.list("/file-manager/folders", opts);
  }

  async getFileFolder(folderId: string): Promise<any> {
    return this.request(`/file-manager/folders/${seg(folderId)}`);
  }

  // --------------------------------------------------------- Landing pages

  async listLandingPages(opts?: ListOptions): Promise<{
    landing_pages: MailchimpLandingPage[];
    total_items?: number;
  }> {
    return this.list("/landing-pages", opts);
  }

  async getLandingPage(pageId: string): Promise<MailchimpLandingPage> {
    return this.request(`/landing-pages/${seg(pageId)}`);
  }

  async getLandingPageContent(pageId: string): Promise<any> {
    return this.request(`/landing-pages/${seg(pageId)}/content`);
  }

  // --------------------------------------------------------- Conversations

  async listConversations(opts?: ListOptions): Promise<{
    conversations: MailchimpConversation[];
    total_items?: number;
  }> {
    return this.list("/conversations", opts);
  }

  async getConversation(conversationId: string): Promise<MailchimpConversation> {
    return this.request(`/conversations/${seg(conversationId)}`);
  }

  async listConversationMessages(conversationId: string): Promise<any> {
    return this.request(`/conversations/${seg(conversationId)}/messages`);
  }

  // ------------------------------------------------------------ E-commerce

  async listStores(opts?: ListOptions): Promise<{
    stores: MailchimpStore[];
    total_items?: number;
  }> {
    return this.list("/ecommerce/stores", opts);
  }

  async getStore(storeId: string): Promise<MailchimpStore> {
    return this.request(`/ecommerce/stores/${seg(storeId)}`);
  }

  async listAllOrders(opts?: ListOptions): Promise<any> {
    return this.list("/ecommerce/orders", opts);
  }

  async listProducts(
    storeId: string,
    opts?: ListOptions
  ): Promise<{ products: MailchimpProduct[]; total_items?: number }> {
    return this.list(`/ecommerce/stores/${seg(storeId)}/products`, opts);
  }

  async getProduct(storeId: string, productId: string): Promise<MailchimpProduct> {
    return this.request(
      `/ecommerce/stores/${seg(storeId)}/products/${seg(productId)}`
    );
  }

  async listProductVariants(
    storeId: string,
    productId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/ecommerce/stores/${seg(storeId)}/products/${seg(productId)}/variants`,
      opts
    );
  }

  async getProductVariant(
    storeId: string,
    productId: string,
    variantId: string
  ): Promise<any> {
    return this.request(
      `/ecommerce/stores/${seg(storeId)}/products/${seg(
        productId
      )}/variants/${seg(variantId)}`
    );
  }

  async listOrders(
    storeId: string,
    opts?: ListOptions
  ): Promise<{ orders: MailchimpOrder[]; total_items?: number }> {
    return this.list(`/ecommerce/stores/${seg(storeId)}/orders`, opts);
  }

  async getOrder(storeId: string, orderId: string): Promise<MailchimpOrder> {
    return this.request(
      `/ecommerce/stores/${seg(storeId)}/orders/${seg(orderId)}`
    );
  }

  async getOrderLines(
    storeId: string,
    orderId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/ecommerce/stores/${seg(storeId)}/orders/${seg(orderId)}/lines`,
      opts
    );
  }

  async listCustomers(storeId: string, opts?: ListOptions): Promise<any> {
    return this.list(`/ecommerce/stores/${seg(storeId)}/customers`, opts);
  }

  async getCustomer(storeId: string, customerId: string): Promise<any> {
    return this.request(
      `/ecommerce/stores/${seg(storeId)}/customers/${seg(customerId)}`
    );
  }

  async listCarts(storeId: string, opts?: ListOptions): Promise<any> {
    return this.list(`/ecommerce/stores/${seg(storeId)}/carts`, opts);
  }

  async getCart(storeId: string, cartId: string): Promise<any> {
    return this.request(
      `/ecommerce/stores/${seg(storeId)}/carts/${seg(cartId)}`
    );
  }

  async getCartLines(
    storeId: string,
    cartId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/ecommerce/stores/${seg(storeId)}/carts/${seg(cartId)}/lines`,
      opts
    );
  }

  async listPromoRules(storeId: string, opts?: ListOptions): Promise<any> {
    return this.list(`/ecommerce/stores/${seg(storeId)}/promo-rules`, opts);
  }

  async getPromoRule(storeId: string, promoRuleId: string): Promise<any> {
    return this.request(
      `/ecommerce/stores/${seg(storeId)}/promo-rules/${seg(promoRuleId)}`
    );
  }

  async listPromoCodes(
    storeId: string,
    promoRuleId: string,
    opts?: ListOptions
  ): Promise<any> {
    return this.list(
      `/ecommerce/stores/${seg(storeId)}/promo-rules/${seg(
        promoRuleId
      )}/promo-codes`,
      opts
    );
  }

  async getPromoCode(
    storeId: string,
    promoRuleId: string,
    promoCodeId: string
  ): Promise<any> {
    return this.request(
      `/ecommerce/stores/${seg(storeId)}/promo-rules/${seg(
        promoRuleId
      )}/promo-codes/${seg(promoCodeId)}`
    );
  }
}
