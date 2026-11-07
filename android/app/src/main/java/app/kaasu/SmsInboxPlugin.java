package app.kaasu;

import android.Manifest;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.Settings;
import android.provider.Telephony;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "SmsInbox", permissions = { @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS }) })
public class SmsInboxPlugin extends Plugin {

    private static final int MAX_LIMIT = 5000;

    @PluginMethod
    public void read(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "readAfterPermission");
            return;
        }
        readInbox(call);
    }

    @PermissionCallback
    private void readAfterPermission(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            readInbox(call);
        } else {
            call.reject("SMS permission was not granted");
        }
    }

    private void readInbox(PluginCall call) {
        // getDouble returns null for timestamps, because they arrive as JSON longs.
        long since = call.getData().optLong("sinceMs", -1);
        Integer limit = call.getInt("limit");
        if (since < 0 || limit == null || limit < 1 || limit > MAX_LIMIT) {
            call.reject("sinceMs must be 0 or more, and limit must be 1 to " + MAX_LIMIT);
            return;
        }

        String[] columns = { Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE };
        String[] args = { String.valueOf(since) };
        JSArray messages = new JSArray();

        try (
            Cursor cursor = getContext()
                .getContentResolver()
                .query(Telephony.Sms.Inbox.CONTENT_URI, columns, Telephony.Sms.DATE + " > ?", args, Telephony.Sms.DATE + " ASC")
        ) {
            if (cursor == null) {
                call.reject("Could not open the SMS inbox");
                return;
            }
            while (cursor.moveToNext() && messages.length() < limit) {
                JSObject message = new JSObject();
                message.put("id", cursor.getString(0));
                message.put("address", cursor.isNull(1) ? "" : cursor.getString(1));
                message.put("body", cursor.isNull(2) ? "" : cursor.getString(2));
                message.put("date", cursor.getLong(3));
                messages.put(message);
            }
        } catch (RuntimeException e) {
            call.reject("Could not read the SMS inbox", e);
            return;
        }

        JSObject result = new JSObject();
        result.put("messages", messages);
        call.resolve(result);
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
