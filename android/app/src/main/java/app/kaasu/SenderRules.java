package app.kaasu;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Who may be read, with no Android dependency so JVM tests can cover it. src/domain/senders.ts holds the same rule,
 * and android/app/src/test/resources/sender-cases.tsv keeps the two in agreement.
 */
final class SenderRules {

    static final int MAX_SENDERS = 500;
    static final int MAX_NAME_LENGTH = 64;
    static final int MAX_BODY_LENGTH = 5000;
    static final int MAX_KNOWN = 1500;
    /** Newest first, so a cut-off list keeps the senders most likely to matter. */
    static final String SENDER_ORDER = "date DESC";

    // The values of Telephony.Sms._ID, ADDRESS, DATE and BODY. Only BODY_COLUMNS may name the body.
    static final String[] SENDER_COLUMNS = { "address" };
    static final String[] MATCH_COLUMNS = { "_id", "address", "date" };
    static final String[] BODY_COLUMNS = { "_id", "body" };

    private SenderRules() {}

    private static String clean(String address) {
        return address.replaceAll("[^A-Za-z0-9+-]", "").toUpperCase(Locale.ROOT);
    }

    private static boolean isPersonalClean(String clean) {
        String plain = clean.replace("-", "");
        int start = plain.startsWith("+") ? 1 : 0;
        if (plain.length() - start < 10) return false;
        for (int i = start; i < plain.length(); i++) {
            if (plain.charAt(i) < '0' || plain.charAt(i) > '9') return false;
        }
        return true;
    }

    static boolean isPersonalNumber(String address) {
        return address != null && isPersonalClean(clean(address));
    }

    /** The name without a 2-character prefix or 1-character suffix, or null when it must never be offered. */
    static String coreName(String address) {
        if (address == null || address.length() > MAX_NAME_LENGTH) return null;
        String clean = clean(address);
        if (isPersonalClean(clean)) return null;
        List<String> parts = new ArrayList<>();
        for (String part : clean.replace("+", "").split("-")) {
            if (!part.isEmpty()) parts.add(part);
        }
        if (parts.size() > 1 && parts.get(0).length() == 2) parts.remove(0);
        if (parts.size() > 1 && parts.get(parts.size() - 1).length() == 1) parts.remove(parts.size() - 1);
        if (parts.isEmpty()) return null;
        StringBuilder core = new StringBuilder();
        for (String part : parts) core.append(part);
        return isPersonalClean(core.toString()) ? null : core.toString();
    }

    static boolean isApproved(Set<String> approved, String address) {
        String core = coreName(address);
        return core != null && approved.contains(core);
    }

    /** Returns the set, or null unless this is 1 to MAX_SENDERS core names exactly as coreName gives them. */
    static Set<String> parseApproved(List<?> names) {
        if (names == null || names.isEmpty() || names.size() > MAX_SENDERS) return null;
        Set<String> approved = new HashSet<>();
        for (Object name : names) {
            if (!(name instanceof String) || !name.equals(coreName((String) name))) return null;
            approved.add((String) name);
        }
        return approved;
    }

    /** Names that already have an answer. Returns the set, or null unless this is at most MAX_KNOWN core names. */
    static Set<String> parseKnown(List<?> names) {
        if (names == null || names.size() > MAX_KNOWN) return null;
        Set<String> known = new HashSet<>();
        for (Object name : names) {
            if (!(name instanceof String) || !name.equals(coreName((String) name))) return null;
            known.add((String) name);
        }
        return known;
    }

    static boolean isValidFilter(Object text) {
        if (!(text instanceof String)) return false;
        String filter = (String) text;
        if (filter.isEmpty() || filter.length() > MAX_NAME_LENGTH) return false;
        return filter.equals(clean(filter)) && filter.indexOf('+') < 0 && filter.indexOf('-') < 0;
    }

    /** Counts matches rather than messages, because a message deleted before its body is fetched makes a page short. */
    static boolean hasMore(int matches, int limit) {
        return matches >= limit;
    }

    static String boundedBody(String body) {
        if (body == null) return "";
        return body.length() > MAX_BODY_LENGTH ? body.substring(0, MAX_BODY_LENGTH) : body;
    }

    /** Sender counts, holding at most MAX_SENDERS new names plus the known ones, however many messages it sees. */
    static final class Tally {

        private final Map<String, Integer> counts = new HashMap<>();
        private final Set<String> known;
        private final String contains;
        private boolean truncated = false;
        private int newNames = 0;

        Tally() {
            this(new HashSet<String>(), null);
        }

        /** Known names don't use up the cap, so they can't crowd out new ones. A null `contains` keeps every name. */
        Tally(Set<String> known, String contains) {
            this.known = known;
            this.contains = contains;
        }

        void add(String address) {
            String core = coreName(address);
            if (core == null || (contains != null && !core.contains(contains))) return;
            Integer count = counts.get(core);
            if (count != null) {
                counts.put(core, count + 1);
            } else if (known.contains(core)) {
                counts.put(core, 1);
            } else if (newNames < MAX_SENDERS) {
                counts.put(core, 1);
                newNames++;
            } else {
                truncated = true;
            }
        }

        Map<String, Integer> counts() {
            return counts;
        }

        boolean truncated() {
            return truncated;
        }
    }
}
