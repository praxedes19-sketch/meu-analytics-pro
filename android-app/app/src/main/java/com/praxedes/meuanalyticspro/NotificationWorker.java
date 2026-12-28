package com.praxedes.meuanalyticspro;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

public class NotificationWorker extends Worker {

    private static final String BASE_URL = "https://meu-analytics-pro.praxedes19.workers.dev";

    public NotificationWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        HttpURLConnection conn = null;
        try {
            int lastId = NotificationHelper.getLastNotificationId(ctx);
            URL url = new URL(BASE_URL + "/api/notifications/pending?after_id=" + lastId);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);

            if (conn.getResponseCode() != 200) {
                return Result.retry();
            }

            BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
            reader.close();

            JSONObject json = new JSONObject(sb.toString());
            JSONArray items = json.optJSONArray("items");
            if (items != null && items.length() > 0) {
                // Na primeira sincronização (lastId == 0), apenas sincroniza o último ID sem disparar alertas antigos
                if (lastId == 0) {
                    int latestId = json.optInt("latest_id", 0);
                    NotificationHelper.setLastNotificationId(ctx, latestId);
                } else {
                    for (int i = 0; i < items.length(); i++) {
                        JSONObject item = items.getJSONObject(i);
                        int id = item.optInt("id", (int) (System.currentTimeMillis() % 100000));
                        String title = item.optString("title", "Meu Analytics Pro");
                        String body = item.optString("body", "");
                        NotificationHelper.show(ctx, title, body, id);
                    }
                }
            }
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
