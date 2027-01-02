package com.primegram.app;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Google Play subscriptions. It only buys and lists; the server decides what a purchase unlocks. */
@CapacitorPlugin(name = "PlayBilling")
public class PlayBillingPlugin extends Plugin {
    private BillingClient client;
    private PluginCall buying;
    private final Map<String, ProductDetails> details = new HashMap<>();

    @Override
    public void load() {
        client = BillingClient.newBuilder(getContext())
            .setListener(this::onPurchases)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
    }

    private void ready(PluginCall call, Runnable then) {
        if (client.isReady()) { then.run(); return; }
        client.startConnection(new BillingClientStateListener() {
            private boolean answered = false;
            @Override public void onBillingSetupFinished(BillingResult result) {
                if (answered) return;
                answered = true;
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) then.run();
                else call.reject("Google Play isn't available on this phone");
            }
            @Override public void onBillingServiceDisconnected() { }
        });
    }

    @PluginMethod
    public void products(PluginCall call) {
        List<QueryProductDetailsParams.Product> wanted = new ArrayList<>();
        try {
            for (Object id : call.getArray("ids").toList()) {
                wanted.add(QueryProductDetailsParams.Product.newBuilder().setProductId(String.valueOf(id)).setProductType(BillingClient.ProductType.SUBS).build());
            }
        } catch (Exception e) { call.reject("No plans asked for"); return; }
        ready(call, () -> client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(wanted).build(), (result, found) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) { call.reject("Couldn't load the plans from Google Play"); return; }
            JSArray list = new JSArray();
            for (ProductDetails product : found.getProductDetailsList()) {
                ProductDetails.SubscriptionOfferDetails offer = basePlan(product);
                if (offer == null) continue;
                details.put(product.getProductId(), product);
                List<ProductDetails.PricingPhase> phases = offer.getPricingPhases().getPricingPhaseList();
                ProductDetails.PricingPhase price = phases.get(phases.size() - 1);
                JSObject item = new JSObject();
                item.put("id", product.getProductId());
                item.put("price", price.getFormattedPrice());
                item.put("period", price.getBillingPeriod());
                list.put(item);
            }
            JSObject out = new JSObject();
            out.put("products", list);
            call.resolve(out);
        }));
    }

    /** The plain plan, without any introductory offer, so the price shown is the price charged. */
    private static ProductDetails.SubscriptionOfferDetails basePlan(ProductDetails product) {
        List<ProductDetails.SubscriptionOfferDetails> offers = product.getSubscriptionOfferDetails();
        if (offers == null) return null;
        for (ProductDetails.SubscriptionOfferDetails offer : offers) if (offer.getOfferId() == null) return offer;
        return null;
    }

    @PluginMethod
    public void buy(PluginCall call) {
        String id = call.getString("id");
        String account = call.getString("accountId");
        String replacing = call.getString("replaceToken");
        ProductDetails product = id == null ? null : details.get(id);
        ProductDetails.SubscriptionOfferDetails offer = product == null ? null : basePlan(product);
        if (offer == null || account == null) { call.reject("That plan isn't available"); return; }
        if (buying != null) buying.reject("Cancelled");
        buying = call;
        ready(call, () -> {
            BillingFlowParams.Builder flow = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(BillingFlowParams.ProductDetailsParams.newBuilder()
                    .setProductDetails(product).setOfferToken(offer.getOfferToken()).build()))
                .setObfuscatedAccountId(account);
            if (replacing != null) flow.setSubscriptionUpdateParams(BillingFlowParams.SubscriptionUpdateParams.newBuilder().setOldPurchaseToken(replacing).build());
            getActivity().runOnUiThread(() -> {
                BillingResult started = client.launchBillingFlow(getActivity(), flow.build());
                if (started.getResponseCode() != BillingClient.BillingResponseCode.OK) { buying = null; call.reject("Google Play couldn't start the payment"); }
            });
        });
    }

    private void onPurchases(BillingResult result, List<Purchase> purchases) {
        PluginCall call = buying;
        buying = null;
        if (call == null) return;
        if (result.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED) { JSObject out = new JSObject(); out.put("cancelled", true); call.resolve(out); return; }
        if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) { call.reject("The payment didn't go through"); return; }
        JSObject out = new JSObject();
        out.put("purchases", list(purchases));
        call.resolve(out);
    }

    @PluginMethod
    public void owned(PluginCall call) {
        ready(call, () -> client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build(), (result, purchases) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) { call.reject("Couldn't read your Google Play subscriptions"); return; }
            JSObject out = new JSObject();
            out.put("purchases", list(purchases));
            call.resolve(out);
        }));
    }

    private static JSArray list(List<Purchase> purchases) {
        JSArray out = new JSArray();
        if (purchases == null) return out;
        for (Purchase purchase : purchases) {
            JSObject item = new JSObject();
            item.put("token", purchase.getPurchaseToken());
            item.put("pending", purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED);
            out.put(item);
        }
        return out;
    }
}
