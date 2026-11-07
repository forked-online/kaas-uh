package app.kaasu;

import android.Manifest;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.Settings;
import android.provider.Telephony;
import android.text.TextUtils;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;

/** Android can't limit READ_SMS by sender, so this class is where Kaasu limits itself. It only reads when asked, and only what it was asked for. */
@CapacitorPlugin(name = "SmsInbox", permissions = { @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS }) })
public class SmsInboxPlugin extends Plugin {

    private static final int MAX_LIMIT = 5000;
    private static final int BODY_BATCH = 200;
    private static final String SINCE = Telephony.Sms.DATE + " > ?";

    private boolean granted(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) return true;
        call.reject("SMS permission was not granted");
        return false;
    }

    /** Sender names and counts. Reads the address column only. */
    @PluginMethod
    public void listSenders(PluginCall call) {
        if (!granted(call)) return;
        // getDouble returns null for timestamps, because they arrive as JSON longs.
        long since = call.getData().optLong("sinceMs", -1);
        if (since < 0) {
            call.reject("sinceMs must be 0 or more");
            return;
        }

        JSONArray rawKnown = call.getData().optJSONArray("known");
        Set<String> known = rawKnown == null ? Collections.<String>emptySet() : SenderRules.parseKnown(namesFrom(rawKnown, SenderRules.MAX_KNOWN));
        if (known == null) {
            call.reject("known must be at most " + SenderRules.MAX_KNOWN + " sender names");
            return;
        }
        Object contains = call.getData().opt("contains");
        if (contains != null && !SenderRules.isValidFilter(contains)) {
            call.reject("contains must be 1 to " + SenderRules.MAX_NAME_LENGTH + " capital letters or digits");
            return;
        }

        SenderRules.Tally tally = new SenderRules.Tally(known, (String) contains);
        String[] args = { String.valueOf(since) };
        try (
            Cursor cursor = getContext()
                .getContentResolver()
                .query(Telephony.Sms.Inbox.CONTENT_URI, SenderRules.SENDER_COLUMNS, SINCE, args, SenderRules.SENDER_ORDER)
        ) {
            if (cursor == null) {
                call.reject("Could not open the SMS inbox");
                return;
            }
            while (cursor.moveToNext()) tally.add(cursor.isNull(0) ? null : cursor.getString(0));
        } catch (RuntimeException e) {
            call.reject("Could not read the SMS inbox", e);
            return;
        }

        JSArray senders = new JSArray();
        for (Map.Entry<String, Integer> entry : tally.counts().entrySet()) {
            JSObject sender = new JSObject();
            sender.put("name", entry.getKey());
            sender.put("count", entry.getValue());
            senders.put(sender);
        }
        JSObject result = new JSObject();
        result.put("senders", senders);
        result.put("truncated", tally.truncated());
        call.resolve(result);
    }

    /** Text from approved senders only. Addresses are checked first, and a body is only fetched for a match. */
    @PluginMethod
    public void read(PluginCall call) {
        if (!granted(call)) return;
        long since = call.getData().optLong("sinceMs", -1);
        Integer limit = call.getInt("limit");
        if (since < 0 || limit == null || limit < 1 || limit > MAX_LIMIT) {
            call.reject("sinceMs must be 0 or more, and limit must be 1 to " + MAX_LIMIT);
            return;
        }
        Set<String> approved = SenderRules.parseApproved(namesFrom(call.getData().optJSONArray("senders"), SenderRules.MAX_SENDERS));
        if (approved == null) {
            call.reject("senders must be 1 to " + SenderRules.MAX_SENDERS + " approved sender names");
            return;
        }

        List<String[]> matches = new ArrayList<>();
        String[] args = { String.valueOf(since) };
        try (
            Cursor cursor = getContext()
                .getContentResolver()
                .query(Telephony.Sms.Inbox.CONTENT_URI, SenderRules.MATCH_COLUMNS, SINCE, args, Telephony.Sms.DATE + " ASC")
        ) {
            if (cursor == null) {
                call.reject("Could not open the SMS inbox");
                return;
            }
            while (matches.size() < limit && cursor.moveToNext()) {
                String address = cursor.isNull(1) ? null : cursor.getString(1);
                if (SenderRules.isApproved(approved, address)) matches.add(new String[] { cursor.getString(0), address, cursor.getString(2) });
            }
        } catch (RuntimeException e) {
            call.reject("Could not read the SMS inbox", e);
            return;
        }

        JSArray messages = new JSArray();
        try {
            for (int from = 0; from < matches.size(); from += BODY_BATCH) {
                List<String[]> batch = matches.subList(from, Math.min(from + BODY_BATCH, matches.size()));
                Map<String, String> bodies = bodiesOf(batch);
                for (String[] match : batch) {
                    // A message deleted since the first query simply isn't returned.
                    if (!bodies.containsKey(match[0])) continue;
                    JSObject message = new JSObject();
                    message.put("id", match[0]);
                    message.put("address", match[1]);
                    message.put("body", bodies.get(match[0]));
                    message.put("date", Long.parseLong(match[2]));
                    messages.put(message);
                }
            }
        } catch (RuntimeException e) {
            call.reject("Could not read the SMS inbox", e);
            return;
        }

        JSObject result = new JSObject();
        result.put("messages", messages);
        result.put("more", SenderRules.hasMore(matches.size(), limit));
        call.resolve(result);
    }

    private static List<?> namesFrom(JSONArray senders, int max) {
        if (senders == null) return null;
        // Checked here too, so a huge list isn't copied before being refused.
        if (senders.length() > max) return null;
        List<Object> names = new ArrayList<>();
        for (int i = 0; i < senders.length(); i++) names.add(senders.opt(i));
        return names;
    }

    private Map<String, String> bodiesOf(List<String[]> batch) {
        String[] ids = new String[batch.size()];
        for (int i = 0; i < ids.length; i++) ids[i] = batch.get(i)[0];
        String where = Telephony.Sms._ID + " IN (" + TextUtils.join(",", Collections.nCopies(ids.length, "?")) + ")";
        Map<String, String> bodies = new HashMap<>();
        try (Cursor cursor = getContext().getContentResolver().query(Telephony.Sms.Inbox.CONTENT_URI, SenderRules.BODY_COLUMNS, where, ids, null)) {
            if (cursor == null) throw new IllegalStateException("Could not open the SMS inbox");
            while (cursor.moveToNext()) bodies.put(cursor.getString(0), SenderRules.boundedBody(cursor.isNull(1) ? null : cursor.getString(1)));
        }
        return bodies;
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
