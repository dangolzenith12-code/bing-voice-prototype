import crypto from 'node:crypto';
import type {
  AssistantMessageInput,
  AssistantResponseDto,
  AssistantTurnDto,
  BookingDto,
  CollectorProgressStatus,
  NluProvider,
  PickupDraftDto,
  PreferredLang,
} from '@bing/shared';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import {
  addresses,
  bookings,
  bookingStatusHistory,
  conversationTurns,
  pickupDrafts,
  wardSchedules,
  wardVanObservations,
} from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { queryBookingsForResident } from '../bookings/routes.js';
import {
  acceptCollectorJobTx,
  advanceCollectorJobStatusTx,
  listCollectorQueues,
} from '../collectors/service.js';

function formatBagsLocalized(
  lang: PreferredLang,
  counts: { wet: number; dry: number; other: number },
): string {
  const { wet, dry, other } = counts;
  if (lang === 'en') {
    const f = (n: number, label: string) => `${n} ${label} bag${n > 1 ? 's' : ''}`;
    return [wet ? f(wet, 'wet') : '', dry ? f(dry, 'dry') : '', other ? `${other} bag${other > 1 ? 's' : ''}` : '']
      .filter(Boolean)
      .join(' and ');
  }
  const hi = lang === 'hi';
  const parts = [
    wet ? `${wet} ${hi ? 'गीला' : 'ಹಸಿ'}` : '',
    dry ? `${dry} ${hi ? 'सूखा' : 'ಒಣ'}` : '',
  ].filter(Boolean);
  if (parts.length > 0) {
    return `${parts.join(hi ? ' और ' : ' ಮತ್ತು ')} ${hi ? 'बैग' : 'ಬ್ಯಾಗ್'}`;
  }
  if (other > 0) {
    return `${other} ${hi ? 'बैग' : 'ಬ್ಯಾಗ್'}`;
  }
  return '';
}

function formatTime24Localized(lang: PreferredLang, hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h24 = Number(hStr);
  const min = Number(mStr ?? 0);
  const h12 = h24 % 12 || 12;
  const minPart = min > 0 ? `:${String(min).padStart(2, '0')}` : '';

  if (lang === 'hi') {
    const period = h24 >= 5 && h24 < 12 ? 'सुबह ' : h24 >= 12 && h24 < 17 ? 'दोपहर ' : h24 >= 17 && h24 < 20 ? 'शाम ' : 'रात ';
    return `${period}${h12}${minPart} बजे`;
  }
  if (lang === 'kn') {
    const period = h24 >= 5 && h24 < 12 ? 'ಬೆಳಿಗ್ಗೆ ' : h24 >= 12 && h24 < 17 ? 'ಮಧ್ಯಾಹ್ನ ' : h24 >= 17 && h24 < 20 ? 'ಸಂಜೆ ' : 'ರಾತ್ರಿ ';
    return `${period}${h12}${minPart} ಗಂಟೆಗೆ`;
  }
  return `${h12}${minPart} ${h24 >= 12 ? 'PM' : 'AM'}`;
}

function slotTimestampsFrom24h(
  scheduledDate: string,
  hhmm: string,
): { start: Date; end: Date; label: string } {
  const [hStr, mStr] = hhmm.split(':');
  const h24 = Number(hStr);
  const min = Number(mStr ?? 0);
  const startIso = `${scheduledDate}T${String(h24).padStart(2, '0')}:${String(min).padStart(2, '0')}:00+05:30`;
  const start = new Date(startIso);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const label = formatTime24Localized('en', hhmm);
  return { start, end, label };
}

function slotTimestampsFromWindow(scheduledDate: string, windowLabel: string): {
  start: Date;
  end: Date;
  label: string;
} {
  const lower = windowLabel.toLowerCase();
  let startHour = 18;
  let endHour = 20;
  if (lower.includes('morning')) {
    startHour = 8;
    endHour = 10;
  } else if (lower.includes('afternoon')) {
    startHour = 13;
    endHour = 15;
  }
  const start = new Date(`${scheduledDate}T${String(startHour).padStart(2, '0')}:00:00+05:30`);
  const end = new Date(`${scheduledDate}T${String(endHour).padStart(2, '0')}:00:00+05:30`);
  return { start, end, label: windowLabel };
}

function renderReply(
  lang: PreferredLang,
  key:
    | 'preview'
    | 'changedTime'
    | 'changedBags'
    | 'booked'
    | 'askSlot'
    | 'askTime'
    | 'askBags'
    | 'askChange'
    | 'askAddress'
    | 'cancelled'
    | 'noDraftToConfirm'
    | 'okNoPickup'
    | 'didntGet',
  params: { bags?: string; slot?: string; ward?: string } = {},
): string {
  const bags = params.bags ?? '';
  const slot = params.slot ?? '';
  const ward = params.ward ?? 'your saved address';

  const templates: Record<PreferredLang, Record<typeof key, string>> = {
    en: {
      preview: `Got it — ${bags} for ${slot} at ${ward}. Tap Confirm Pickup or say "confirm" to book.`,
      changedTime: `Updated pickup time to ${slot}. Say "confirm" or tap Confirm Pickup to submit.`,
      changedBags: `Updated bag count to ${bags}. Say "confirm" or tap Confirm Pickup to submit.`,
      booked: `Confirmed! Your pickup for ${bags} (${slot}) is now saved and visible to collectors.`,
      askSlot: `Sure — what time and how many wet or dry bags do you need picked up?`,
      askTime: `Got ${bags}. What pickup time or slot works for you?`,
      askBags: `Got ${slot}. How many wet, dry, or other waste bags do you have?`,
      askChange: `What would you like to change — the pickup time or bag count?`,
      askAddress: `Please save or enter a pickup address first before booking.`,
      cancelled: `Cancelled your current draft. Tell me anytime if you want to request a new pickup.`,
      noDraftToConfirm: `There is no complete draft ready to confirm yet. Tell me your bags and preferred pickup time first.`,
      okNoPickup: `Okay, I did not submit or confirm anything. Tell me what you would like to do.`,
      didntGet: `Sorry, I didn't catch that. Try saying e.g. "Pick up 2 wet bags at 7 PM" or ask about the municipal van.`,
    },
    hi: {
      preview: `ठीक है — ${bags}, ${slot} (${ward}) के लिए। बुक करने के लिए "ठीक है" बोलें या Confirm Pickup दबाएं।`,
      changedTime: `पिकअप का समय ${slot} कर दिया है। पक्का करने के लिए "ठीक है" बोलें।`,
      changedBags: `बैग की संख्या ${bags} कर दी है। पक्का करने के लिए "ठीक है" बोलें।`,
      booked: `पक्का हो गया! ${bags} (${slot}) का आपका पिकअप अब कलेक्टर को दिख रहा है।`,
      askSlot: `ज़रूर — किस समय और कितने गीले या सूखे बैग उठवाने हैं?`,
      askTime: `ठीक है, ${bags}। किस समय पिकअप रखना है?`,
      askBags: `ठीक है, ${slot}। कितने गीले या सूखे बैग हैं?`,
      askChange: `क्या बदलना है — पिकअप का समय या बैग की संख्या?`,
      askAddress: `कृपया पहले अपना पिकअप पता जोड़ें।`,
      cancelled: `ड्राफ़्ट रद्द कर दिया गया है। नया पिकअप चाहिए तो बताएं।`,
      noDraftToConfirm: `अभी कन्फर्म करने के लिए कोई पूरा ड्राफ़्ट नहीं है। पहले बैग और समय बताएं।`,
      okNoPickup: `ठीक है, मैंने कुछ भी बुक या कन्फर्म नहीं किया। बताएं क्या मदद करूँ।`,
      didntGet: `माफ़ कीजिए, समझ नहीं आया। जैसे बोलें: "शाम 7 बजे 2 गीले बैग ले जाओ"।`,
    },
    kn: {
      preview: `ಸರಿ — ${bags}, ${slot} (${ward}) ಗೆ. ಬುಕ್ ಮಾಡಲು "ಆಯ್ತು" ಎನ್ನಿ ಅಥವಾ Confirm Pickup ಒತ್ತಿ.`,
      changedTime: `ಪಿಕ್‌ಅಪ್ ಸಮಯವನ್ನು ${slot} ಗೆ ಬದಲಾಯಿಸಲಾಗಿದೆ. ದೃಢೀಕರಿಸಲು "ಆಯ್ತು" ಎನ್ನಿ.`,
      changedBags: `ಬ್ಯಾಗ್ ಸಂಖ್ಯೆಯನ್ನು ${bags} ಎಂದು ಬದಲಾಯಿಸಲಾಗಿದೆ. ದೃಢೀಕರಿಸಲು "ಆಯ್ತು" ಎನ್ನಿ.`,
      booked: `ದೃಢೀಕರಿಸಲಾಗಿದೆ! ${bags} (${slot}) ಪಿಕ್‌ಅಪ್ ಈಗ ಕಲೆಕ್ಟರ್‌ಗಳಿಗೆ ಕಾಣಿಸುತ್ತದೆ.`,
      askSlot: `ಸರಿ — ಯಾವ ಸಮಯಕ್ಕೆ ಮತ್ತು ಎಷ್ಟು ಹಸಿ ಅಥವಾ ಒಣ ಬ್ಯಾಗ್ ತೆಗೆದುಕೊಳ್ಳಬೇಕು?`,
      askTime: `ಸರಿ, ${bags}. ಯಾವ ಸಮಯಕ್ಕೆ ಪಿಕ್‌ಅಪ್ ಬೇಕು?`,
      askBags: `ಸರಿ, ${slot}. ಎಷ್ಟು ಹಸಿ ಅಥವಾ ಒಣ ಬ್ಯಾಗ್‌ಗಳಿವೆ?`,
      askChange: `ಏನು ಬದಲಾಯಿಸಬೇಕು — ಪಿಕ್‌ಅಪ್ ಸಮಯವೇ ಅಥವಾ ಬ್ಯಾಗ್ ಸಂಖ್ಯೆಯೇ?`,
      askAddress: `ದಯವಿಟ್ಟು ಮೊದಲು ನಿಮ್ಮ ಪಿಕ್‌ಅಪ್ ವಿಳಾಸವನ್ನು ಉಳಿಸಿ.`,
      cancelled: `ನಿಮ್ಮ ಡ್ರಾಫ್ಟ್ ರದ್ದುಮಾಡಲಾಗಿದೆ. ಮತ್ತೆ ಬುಕ್ ಮಾಡಬೇಕಾದರೆ ಹೇಳಿ.`,
      noDraftToConfirm: `ದೃಢೀಕರಿಸಲು ಪೂರ್ಣ ಡ್ರಾಫ್ಟ್ ಇಲ್ಲ. ಮೊದಲು ಬ್ಯಾಗ್ ಮತ್ತು ಸಮಯ ತಿಳಿಸಿ.`,
      okNoPickup: `ಸರಿ, ಯಾವುದೇ ಬುಕಿಂಗ್ ದೃಢೀಕರಿಸಿಲ್ಲ. ನಿಮಗೆ ಏನು ಬೇಕು ತಿಳಿಸಿ.`,
      didntGet: `ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ. ಉದಾಹರಣೆಗೆ: "ಸಂಜೆ 7 ಗಂಟೆಗೆ 2 ಹಸಿ ಬ್ಯಾಗ್ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ" ಎಂದು ಹೇಳಿ.`,
    },
  };

  return templates[lang][key];
}

export class AssistantService {
  constructor(
    private readonly db: AppDatabase,
    private readonly nlu: NluProvider,
  ) {}

  private providerMeta() {
    return {
      nluProvider: this.nlu.name,
      isDevelopmentMode: this.nlu.isMock,
      notice:
        'Development local rule NLU behind replaceable NluProvider interface (not production cloud ML).',
    };
  }

  private async resolveDefaultAddress(residentId: string) {
    const rows = await this.db
      .select()
      .from(addresses)
      .where(and(eq(addresses.residentId, residentId), isNull(addresses.deletedAt)))
      .orderBy(desc(addresses.isDefault), desc(addresses.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }

  private async toDraftDto(
    draftRow: typeof pickupDrafts.$inferSelect,
  ): Promise<PickupDraftDto> {
    let addrDto: PickupDraftDto['address'] = null;
    if (draftRow.addressId) {
      const [addr] = await this.db
        .select()
        .from(addresses)
        .where(eq(addresses.id, draftRow.addressId))
        .limit(1);
      if (addr) {
        addrDto = {
          id: addr.id,
          label: addr.label,
          flatOrHouse: addr.flatOrHouse,
          streetLine: addr.streetLine,
          wardOrArea: addr.wardOrArea,
          city: addr.city,
          pincode: addr.pincode,
        };
      }
    }

    return {
      id: draftRow.id,
      residentId: draftRow.residentId,
      status: draftRow.status,
      addressId: draftRow.addressId,
      wetBags: draftRow.wetBags,
      dryBags: draftRow.dryBags,
      otherBags: draftRow.otherBags,
      scheduledDate: draftRow.scheduledDate,
      slotLabel: draftRow.slotLabel,
      slotStartAt: draftRow.slotStartAt?.toISOString() ?? null,
      slotEndAt: draftRow.slotEndAt?.toISOString() ?? null,
      notes: draftRow.notes,
      expiresAt: draftRow.expiresAt.toISOString(),
      updatedAt: draftRow.updatedAt.toISOString(),
      address: addrDto,
    };
  }

  private async findOpenDraft(residentId: string) {
    const now = new Date();
    const [row] = await this.db
      .select()
      .from(pickupDrafts)
      .where(
        and(
          eq(pickupDrafts.residentId, residentId),
          inArray(pickupDrafts.status, ['DRAFT', 'AWAITING_CONFIRMATION']),
          gt(pickupDrafts.expiresAt, now),
        ),
      )
      .orderBy(desc(pickupDrafts.updatedAt))
      .limit(1);
    return row ?? null;
  }

  async getState(residentId: string): Promise<{
    draft: PickupDraftDto | null;
    turns: AssistantTurnDto[];
    providerInfo: AssistantResponseDto['providerInfo'];
  }> {
    const draftRow = await this.findOpenDraft(residentId);
    const turnRows = await this.db
      .select()
      .from(conversationTurns)
      .where(
        and(
          eq(conversationTurns.userId, residentId),
          gt(conversationTurns.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(conversationTurns.createdAt))
      .limit(15);

    return {
      draft: draftRow ? await this.toDraftDto(draftRow) : null,
      turns: turnRows
        .reverse()
        .map((t) => ({
          id: t.id,
          inputMode: t.inputMode,
          rawTranscript: t.rawTranscript,
          detectedLang: t.detectedLang,
          assistantReply: t.assistantReply,
          createdAt: t.createdAt.toISOString(),
        })),
      providerInfo: this.providerMeta(),
    };
  }

  async clearSession(residentId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(pickupDrafts)
        .set({ status: 'ABANDONED', updatedAt: new Date() })
        .where(
          and(
            eq(pickupDrafts.residentId, residentId),
            inArray(pickupDrafts.status, ['DRAFT', 'AWAITING_CONFIRMATION']),
          ),
        );
      await tx.delete(conversationTurns).where(eq(conversationTurns.userId, residentId));
    });
  }

  async discardDraft(residentId: string, draftId: string): Promise<void> {
    const updated = await this.db
      .update(pickupDrafts)
      .set({ status: 'ABANDONED', updatedAt: new Date() })
      .where(
        and(
          eq(pickupDrafts.id, draftId),
          eq(pickupDrafts.residentId, residentId),
          inArray(pickupDrafts.status, ['DRAFT', 'AWAITING_CONFIRMATION']),
        ),
      )
      .returning({ id: pickupDrafts.id });

    if (updated.length === 0) {
      throw new AppError(404, 'DRAFT_NOT_FOUND', 'Active pickup draft not found');
    }
  }

  async confirmDraft(residentId: string, draftId: string): Promise<BookingDto> {
    const now = new Date();
    const bookingId = await this.db.transaction(async (tx) => {
      const [lockedDraft] = await tx
        .select()
        .from(pickupDrafts)
        .where(and(eq(pickupDrafts.id, draftId), eq(pickupDrafts.residentId, residentId)))
        .for('update');

      if (!lockedDraft) {
        throw new AppError(404, 'DRAFT_NOT_FOUND', 'Pickup draft not found');
      }

      if (lockedDraft.status !== 'AWAITING_CONFIRMATION') {
        throw new AppError(
          409,
          'DRAFT_NOT_READY',
          'Pickup draft is incomplete or was already confirmed/cancelled',
        );
      }

      const totalBags = lockedDraft.wetBags + lockedDraft.dryBags + lockedDraft.otherBags;
      if (
        !lockedDraft.addressId ||
        !lockedDraft.scheduledDate ||
        !lockedDraft.slotStartAt ||
        !lockedDraft.slotEndAt ||
        !lockedDraft.slotLabel ||
        totalBags <= 0
      ) {
        throw new AppError(
          400,
          'DRAFT_INCOMPLETE',
          'Pickup draft is missing address, bags, or pickup slot',
        );
      }

      const [inserted] = await tx
        .insert(bookings)
        .values({
          residentId,
          addressId: lockedDraft.addressId,
          sourceDraftId: lockedDraft.id,
          status: 'CONFIRMED',
          dispatchState: 'PENDING_DISPATCH',
          wetBags: lockedDraft.wetBags,
          dryBags: lockedDraft.dryBags,
          otherBags: lockedDraft.otherBags,
          scheduledDate: lockedDraft.scheduledDate,
          slotStartAt: lockedDraft.slotStartAt,
          slotEndAt: lockedDraft.slotEndAt,
          slotLabel: lockedDraft.slotLabel,
          notes: lockedDraft.notes,
          sourceChannel: lockedDraft.sourceChannel,
          sourceLang: lockedDraft.sourceLang,
          confirmedAt: now,
        })
        .returning({ id: bookings.id });

      await tx
        .update(pickupDrafts)
        .set({ status: 'CONFIRMED_CONSUMED', updatedAt: now })
        .where(eq(pickupDrafts.id, lockedDraft.id));

      await tx.insert(bookingStatusHistory).values({
        bookingId: inserted!.id,
        fromStatus: null,
        toStatus: 'CONFIRMED',
        actorUserId: residentId,
        actorRole: 'RESIDENT',
        note: 'Confirmed explicitly by resident from assistant draft',
      });

      return inserted!.id;
    });

    const [booking] = await queryBookingsForResident(this.db, residentId, bookingId);
    if (!booking) {
      throw new AppError(500, 'BOOKING_FETCH_FAILED', 'Confirmed booking could not be loaded');
    }
    return booking;
  }

  async handleMessage(
    residentId: string,
    residentPreferredLang: PreferredLang,
    input: AssistantMessageInput,
  ): Promise<AssistantResponseDto> {
    const sessionId = input.sessionId ?? crypto.randomUUID();
    const defaultAddress = await this.resolveDefaultAddress(residentId);
    const openDraft = await this.findOpenDraft(residentId);

    const activeDraftSummary = openDraft
      ? {
          status: (openDraft.status === 'AWAITING_CONFIRMATION'
            ? 'AWAITING_CONFIRMATION'
            : 'DRAFT') as 'DRAFT' | 'AWAITING_CONFIRMATION',
          wetBags: openDraft.wetBags,
          dryBags: openDraft.dryBags,
          otherBags: openDraft.otherBags,
          slotLabel: openDraft.slotLabel,
        }
      : null;

    const nlu = await this.nlu.parse({
      text: input.text,
      userRole: 'RESIDENT',
      preferredLang: input.language ?? residentPreferredLang,
      languageLocked: input.languageLocked,
      activeDraftSummary,
    });

    const lang = nlu.replyLanguage;
    const now = new Date();
    const draftExpiry = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    const turnExpiry = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    let replyText = '';
    let resultDraft: PickupDraftDto | null = openDraft ? await this.toDraftDto(openDraft) : null;
    let confirmedBooking: BookingDto | null = null;
    let draftIdForTurn: string | null = openDraft?.id ?? null;

    if (nlu.entities.negated) {
      replyText = renderReply(lang, 'okNoPickup');
    } else if (nlu.intent === 'confirm_booking') {
      if (openDraft?.status === 'AWAITING_CONFIRMATION') {
        confirmedBooking = await this.confirmDraft(residentId, openDraft.id);
        resultDraft = null;
        replyText = renderReply(lang, 'booked', {
          bags: formatBagsLocalized(lang, {
            wet: confirmedBooking.wetBags,
            dry: confirmedBooking.dryBags,
            other: confirmedBooking.otherBags,
          }),
          slot: `${confirmedBooking.scheduledDate} ${confirmedBooking.slotLabel}`,
        });
      } else if (openDraft?.status === 'DRAFT') {
        const hasBags = openDraft.wetBags + openDraft.dryBags + openDraft.otherBags > 0;
        const hasSlot = Boolean(openDraft.slotStartAt && openDraft.slotLabel);
        replyText = !hasBags && !hasSlot
          ? renderReply(lang, 'askSlot')
          : !hasSlot
            ? renderReply(lang, 'askTime', {
                bags: formatBagsLocalized(lang, {
                  wet: openDraft.wetBags,
                  dry: openDraft.dryBags,
                  other: openDraft.otherBags,
                }),
              })
            : renderReply(lang, 'askBags', { slot: openDraft.slotLabel ?? '' });
      } else {
        replyText = renderReply(lang, 'noDraftToConfirm');
      }
    } else if (nlu.intent === 'cancel_booking') {
      if (openDraft) {
        await this.discardDraft(residentId, openDraft.id);
        resultDraft = null;
      }
      replyText = renderReply(lang, 'cancelled');
    } else if (nlu.intent === 'van_status') {
      const ward = defaultAddress?.wardOrArea ?? 'Indiranagar';
      const [schedule] = await this.db
        .select()
        .from(wardSchedules)
        .where(eq(wardSchedules.wardOrArea, ward))
        .limit(1);
      const [obs] = await this.db
        .select()
        .from(wardVanObservations)
        .where(eq(wardVanObservations.wardOrArea, ward))
        .orderBy(desc(wardVanObservations.observedAt))
        .limit(1);

      if (obs) {
        replyText = `Last reported van pass in ${ward}: ${obs.observedAt.toLocaleString('en-IN')}. Say "pick up 2 wet bags at 7 PM" to book a collection.`;
      } else if (schedule) {
        replyText = `Configured schedule for ${ward}: ${schedule.typicalWindowStart}–${schedule.typicalWindowEnd}. No pass reported today yet — say a pickup time and bag count to schedule a pickup.`;
      } else {
        replyText =
          lang === 'hi'
            ? `${ward} के लिए आज नगरपालिका गाड़ी की कोई रिपोर्ट दर्ज नहीं है (लाइव GPS उपलब्ध नहीं)। पिकअप बुक करने के लिए समय और बैग बताएं।`
            : lang === 'kn'
              ? `${ward} ಗೆ ಇಂದು ಪಾಲಿಕೆ ಗಾಡಿಯ ವರದಿ ಲಭ್ಯವಿಲ್ಲ (ಲೈವ್ GPS ಇಲ್ಲ). ಪಿಕ್‌ಅಪ್ ಬುಕ್ ಮಾಡಲು ಸಮಯ ಮತ್ತು ಬ್ಯಾಗ್ ಸಂಖ್ಯೆ ತಿಳಿಸಿ.`
              : `No municipal van pass has been reported for ${ward} today (live vehicle GPS is not available). Tell me your bag count and time to book a pickup.`;
      }
    } else if (nlu.intent === 'create_pickup' || nlu.intent === 'modify_booking') {
      const ent = nlu.entities;
      let wet = openDraft?.wetBags ?? 0;
      let dry = openDraft?.dryBags ?? 0;
      let other = openDraft?.otherBags ?? 0;

      let bagsChanged = false;
      for (const cat of ent.clearCategories) {
        if (cat === 'wet' && wet > 0) {
          wet = 0;
          bagsChanged = true;
        }
        if (cat === 'dry' && dry > 0) {
          dry = 0;
          bagsChanged = true;
        }
        if (cat === 'other' && other > 0) {
          other = 0;
          bagsChanged = true;
        }
      }

      if (ent.wetBags !== null || ent.dryBags !== null) {
        if (ent.wetBags !== null) wet = ent.wetBags;
        if (ent.dryBags !== null) dry = ent.dryBags;
        other = 0;
        bagsChanged = true;
      } else if (ent.otherBags !== null) {
        wet = 0;
        dry = 0;
        other = ent.otherBags;
        bagsChanged = true;
      }

      let scheduledDate =
        openDraft?.scheduledDate ??
        ent.pickupDate ??
        new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
      let slotStartAt = openDraft?.slotStartAt ?? null;
      let slotEndAt = openDraft?.slotEndAt ?? null;
      let slotLabel = openDraft?.slotLabel ?? null;
      let timeChanged = false;

      if (ent.pickupTime24h) {
        scheduledDate = ent.pickupDate ?? scheduledDate;
        const slot = slotTimestampsFrom24h(scheduledDate, ent.pickupTime24h);
        slotStartAt = slot.start;
        slotEndAt = slot.end;
        slotLabel = slot.label;
        timeChanged = true;
      } else if (ent.timeWindow) {
        scheduledDate = ent.pickupDate ?? scheduledDate;
        const slot = slotTimestampsFromWindow(scheduledDate, ent.timeWindow);
        slotStartAt = slot.start;
        slotEndAt = slot.end;
        slotLabel = slot.label;
        timeChanged = true;
      }

      const addressId = openDraft?.addressId ?? defaultAddress?.id ?? null;
      const hasBags = wet + dry + other > 0;
      const hasTime = Boolean(slotStartAt && slotLabel);
      const nextStatus = hasBags && hasTime && addressId ? 'AWAITING_CONFIRMATION' : 'DRAFT';

      let savedDraft: typeof pickupDrafts.$inferSelect;
      if (openDraft) {
        const [updated] = await this.db
          .update(pickupDrafts)
          .set({
            status: nextStatus,
            addressId,
            wetBags: wet,
            dryBags: dry,
            otherBags: other,
            scheduledDate,
            slotStartAt,
            slotEndAt,
            slotLabel,
            sourceChannel: input.inputMode,
            sourceLang: lang,
            expiresAt: draftExpiry,
            updatedAt: now,
          })
          .where(eq(pickupDrafts.id, openDraft.id))
          .returning();
        savedDraft = updated!;
      } else {
        const [inserted] = await this.db
          .insert(pickupDrafts)
          .values({
            residentId,
            status: nextStatus,
            addressId,
            wetBags: wet,
            dryBags: dry,
            otherBags: other,
            scheduledDate,
            slotStartAt,
            slotEndAt,
            slotLabel,
            sourceChannel: input.inputMode,
            sourceLang: lang,
            expiresAt: draftExpiry,
          })
          .returning();
        savedDraft = inserted!;
      }

      draftIdForTurn = savedDraft.id;
      resultDraft = await this.toDraftDto(savedDraft);

      const bagsText = formatBagsLocalized(lang, { wet, dry, other });
      const localizedSlot = ent.pickupTime24h
        ? `${scheduledDate} ${formatTime24Localized(lang, ent.pickupTime24h)}`
        : slotLabel
          ? `${scheduledDate} ${slotLabel}`
          : '';

      if (!addressId) {
        replyText = renderReply(lang, 'askAddress');
      } else if (!hasBags && !hasTime) {
        replyText = renderReply(lang, 'askSlot');
      } else if (!hasTime) {
        replyText = renderReply(lang, 'askTime', { bags: bagsText });
      } else if (!hasBags) {
        replyText = renderReply(lang, 'askBags', { slot: localizedSlot });
      } else if (nlu.intent === 'modify_booking' && !timeChanged && !bagsChanged) {
        replyText = renderReply(lang, 'askChange');
      } else if (openDraft && nlu.intent === 'modify_booking' && timeChanged) {
        replyText = renderReply(lang, 'changedTime', { slot: localizedSlot });
      } else if (openDraft && nlu.intent === 'modify_booking' && bagsChanged) {
        replyText = renderReply(lang, 'changedBags', { bags: bagsText });
      } else {
        replyText = renderReply(lang, 'preview', {
          bags: bagsText,
          slot: localizedSlot,
          ward: defaultAddress ? `${defaultAddress.flatOrHouse}, ${defaultAddress.wardOrArea}` : 'your address',
        });
      }
    } else {
      replyText = renderReply(lang, 'didntGet');
    }

    await this.db.insert(conversationTurns).values({
      sessionId,
      userId: residentId,
      roleContext: 'RESIDENT',
      draftId: draftIdForTurn,
      inputMode: input.inputMode,
      rawTranscript: input.text,
      detectedLang: nlu.detectedLanguage,
      mlStructuredJson: nlu,
      assistantReply: replyText,
      expiresAt: turnExpiry,
    });

    return {
      sessionId,
      intent: nlu.intent,
      detectedLanguage: nlu.detectedLanguage,
      replyLanguage: lang,
      replyText,
      sourceChannel: input.inputMode,
      providerInfo: this.providerMeta(),
      draft: resultDraft,
      confirmedBooking,
    };
  }

  async getCollectorState(collectorId: string): Promise<{
    draft: PickupDraftDto | null;
    turns: AssistantTurnDto[];
    providerInfo: AssistantResponseDto['providerInfo'];
  }> {
    const turnRows = await this.db
      .select()
      .from(conversationTurns)
      .where(
        and(
          eq(conversationTurns.userId, collectorId),
          eq(conversationTurns.roleContext, 'COLLECTOR'),
          gt(conversationTurns.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(conversationTurns.createdAt))
      .limit(15);

    return {
      draft: null,
      turns: turnRows
        .reverse()
        .map((t) => ({
          id: t.id,
          inputMode: t.inputMode,
          rawTranscript: t.rawTranscript,
          detectedLang: t.detectedLang,
          assistantReply: t.assistantReply,
          createdAt: t.createdAt.toISOString(),
        })),
      providerInfo: this.providerMeta(),
    };
  }

  async clearCollectorSession(collectorId: string): Promise<void> {
    await this.db
      .delete(conversationTurns)
      .where(
        and(
          eq(conversationTurns.userId, collectorId),
          eq(conversationTurns.roleContext, 'COLLECTOR'),
        ),
      );
  }

  async handleCollectorMessage(
    collectorId: string,
    collectorPreferredLang: PreferredLang,
    input: AssistantMessageInput,
  ): Promise<AssistantResponseDto> {
    const sessionId = input.sessionId ?? crypto.randomUUID();
    const nlu = await this.nlu.parse({
      text: input.text,
      userRole: 'COLLECTOR',
      preferredLang: input.language ?? collectorPreferredLang,
      languageLocked: input.languageLocked,
      activeDraftSummary: null,
    });

    const lang = nlu.replyLanguage;
    const now = new Date();
    const turnExpiry = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const queues = await listCollectorQueues(this.db, collectorId);

    let replyText = '';
    let updatedBooking: BookingDto | null = null;

    if (nlu.entities.negated) {
      replyText =
        lang === 'hi'
          ? 'ठीक है, कोई कार्रवाई नहीं की गई।'
          : lang === 'kn'
            ? 'ಸರಿ, ಯಾವುದೇ ಬದಲಾವಣೆ ಮಾಡಿಲ್ಲ.'
            : 'Okay, no action taken.';
    } else if (nlu.intent === 'collector_accept') {
      const targetAvailable =
        (input.targetJobId
          ? queues.availableJobs.find((j) => j.id === input.targetJobId)
          : undefined) ?? queues.availableJobs[0];

      if (!targetAvailable) {
        replyText =
          lang === 'hi'
            ? 'अभी स्वीकार करने के लिए कोई उपलब्ध पिकअप अनुरोध नहीं है।'
            : lang === 'kn'
              ? 'ಸ್ವೀಕರಿಸಲು ಸದ್ಯಕ್ಕೆ ಯಾವುದೇ ಲಭ್ಯ ಪಿಕ್‌ಅಪ್ ವಿನಂತಿ ಇಲ್ಲ.'
              : 'There are no available pickup requests to accept right now.';
      } else {
        updatedBooking = await acceptCollectorJobTx(this.db, targetAvailable.id, collectorId);
        const area = updatedBooking.address.wardOrArea;
        replyText =
          lang === 'hi'
            ? `${area} का पिकअप स्वीकार किया गया। जाने के लिए "रास्ते में हूँ" बोलें।`
            : lang === 'kn'
              ? `${area} ಪಿಕ್‌ಅಪ್ ವಿನಂತಿಯನ್ನು ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ಹೊರಡುವಾಗ "ಬರುತ್ತಿದ್ದೇನೆ" ಎನ್ನಿ.`
              : `Accepted pickup in ${area} (${updatedBooking.address.flatOrHouse}). Say "on the way" when heading over.`;
      }
    } else if (nlu.intent === 'collector_reject') {
      const nextCount = Math.max(0, queues.availableJobs.length - 1);
      replyText =
        lang === 'hi'
          ? `यह अनुरोध छोड़ दिया गया। कतार में ${nextCount} अन्य अनुरोध उपलब्ध हैं।`
          : lang === 'kn'
            ? `ಈ ವಿನಂತಿಯನ್ನು ಬಿಡಲಾಗಿದೆ. ಕ್ಯೂನಲ್ಲಿ ಇನ್ನೂ ${nextCount} ಲಭ್ಯ ವಿನಂತಿಗಳಿವೆ.`
            : nextCount > 0
              ? `Skipped. ${nextCount} more pickup request(s) available in queue.`
              : 'Skipped. No more open requests in the queue.';
    } else if (
      nlu.intent === 'update_collection_status' &&
      (nlu.entities.targetStatus === 'ON_THE_WAY' ||
        nlu.entities.targetStatus === 'ARRIVED' ||
        nlu.entities.targetStatus === 'COLLECTED')
    ) {
      const desiredStatus = nlu.entities.targetStatus as CollectorProgressStatus;
      const activeJobs = queues.assignedJobs.filter((j) => j.status !== 'COLLECTED');
      const targetAssigned =
        (input.targetJobId
          ? activeJobs.find((j) => j.id === input.targetJobId)
          : undefined) ?? activeJobs[0];

      if (!targetAssigned) {
        replyText =
          lang === 'hi'
            ? 'अपडेट करने के लिए कोई सक्रिय असाइन किया गया पिकअप नहीं मिला।'
            : lang === 'kn'
              ? 'ನವೀಕರಿಸಲು ಯಾವುದೇ ಸಕ್ರಿಯ ನಿಯೋಜಿತ ಪಿಕ್‌ಅಪ್ ಕಂಡುಬಂದಿಲ್ಲ.'
              : 'You have no active assigned pickup to update. Accept an available request first.';
      } else {
        try {
          updatedBooking = await advanceCollectorJobStatusTx(
            this.db,
            targetAssigned.id,
            collectorId,
            desiredStatus,
          );
          replyText =
            lang === 'hi'
              ? `${updatedBooking.address.wardOrArea} की स्थिति ${desiredStatus} पर अपडेट हो गई।`
              : lang === 'kn'
                ? `${updatedBooking.address.wardOrArea} ಸ್ಥಿತಿಯನ್ನು ${desiredStatus} ಗೆ ನವೀಕರಿಸಲಾಗಿದೆ.`
                : `Updated ${updatedBooking.address.wardOrArea} (${updatedBooking.address.flatOrHouse}) to ${desiredStatus}.`;
        } catch (err) {
          if (err instanceof AppError && err.code === 'INVALID_STATUS_TRANSITION') {
            replyText =
              lang === 'hi'
                ? `वर्तमान स्थिति ${targetAssigned.status} है, इसलिए सीधे ${desiredStatus} नहीं कर सकते।`
                : lang === 'kn'
                  ? `ಪ್ರಸ್ತುತ ಸ್ಥಿತಿ ${targetAssigned.status} ಆಗಿರುವುದರಿಂದ ನೇರವಾಗಿ ${desiredStatus} ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.`
                  : `Current status is ${targetAssigned.status}. Advance step-by-step: ACCEPTED → ON_THE_WAY → ARRIVED → COLLECTED.`;
          } else {
            throw err;
          }
        }
      }
    } else if (nlu.intent === 'booking_status') {
      const openCount = queues.availableJobs.length;
      const activeAssigned = queues.assignedJobs.filter((j) => j.status !== 'COLLECTED');
      const topOpen = queues.availableJobs[0];
      const topActive = activeAssigned[0];

      if (lang === 'hi') {
        replyText = `${openCount} खुले अनुरोध और ${activeAssigned.length} सक्रिय काम हैं।${
          topActive
            ? ` सक्रिय काम: ${topActive.address.wardOrArea} (${topActive.status})।`
            : topOpen
              ? ` अगला खुला अनुरोध: ${topOpen.address.wardOrArea}, ${topOpen.slotLabel}।`
              : ''
        }`;
      } else if (lang === 'kn') {
        replyText = `${openCount} ಲಭ್ಯ ವಿನಂತಿಗಳು ಮತ್ತು ${activeAssigned.length} ಸಕ್ರಿಯ ಕೆಲಸಗಳಿವೆ.${
          topActive
            ? ` ಸಕ್ರಿಯ ಕೆಲಸ: ${topActive.address.wardOrArea} (${topActive.status}).`
            : topOpen
              ? ` ಮುಂದಿನ ವಿನಂತಿ: ${topOpen.address.wardOrArea}, ${topOpen.slotLabel}.`
              : ''
        }`;
      } else {
        replyText = `You have ${openCount} available request(s) and ${activeAssigned.length} active pickup(s).${
          topActive
            ? ` Active: ${topActive.address.flatOrHouse}, ${topActive.address.wardOrArea} (${topActive.status}).`
            : topOpen
              ? ` Next available: ${topOpen.address.wardOrArea} for ${topOpen.slotLabel}. Say "accept" to claim it.`
              : ''
        }`;
      }
    } else {
      replyText =
        lang === 'hi'
          ? 'माफ़ कीजिए, समझ नहीं आया। बोलें: "काम बताओ", "एक्सेप्ट", "रास्ते में हूँ", "पहुँच गया", या "उठा लिया"। '
          : lang === 'kn'
            ? 'ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ. ಹೀಗೆ ಹೇಳಿ: "ಪಿಕಪ್ ಓದಿ", "ತಗೋತೀನಿ", "ಬರುತ್ತಿದ್ದೇನೆ", "ಬಂದೆ", ಅಥವಾ "ಸಂಗ್ರಹಿಸಲಾಗಿದೆ".'
            : 'Sorry, try saying "read jobs", "accept", "on the way", "arrived", or "collected".';
    }

    await this.db.insert(conversationTurns).values({
      sessionId,
      userId: collectorId,
      roleContext: 'COLLECTOR',
      draftId: null,
      inputMode: input.inputMode,
      rawTranscript: input.text,
      detectedLang: nlu.detectedLanguage,
      mlStructuredJson: nlu,
      assistantReply: replyText,
      expiresAt: turnExpiry,
    });

    return {
      sessionId,
      intent: nlu.intent,
      detectedLanguage: nlu.detectedLanguage,
      replyLanguage: lang,
      replyText,
      sourceChannel: input.inputMode,
      providerInfo: this.providerMeta(),
      draft: null,
      confirmedBooking: updatedBooking,
    };
  }
}
