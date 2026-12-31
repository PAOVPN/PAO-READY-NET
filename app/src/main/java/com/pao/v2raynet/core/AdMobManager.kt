package com.pao.v2raynet.core

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdListener
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Centralized Google AdMob manager using official Google Test Ad Unit IDs.
 * Keeps all Rewarded, Interstitial, and Adaptive Banner lifecycle handling
 * decoupled from Xray / SSH / SlowDNS tunnel logic.
 */
object AdMobManager {

    // Official Google Test App & Ad Unit IDs
    const val TEST_APP_ID = "ca-app-pub-3940256099942544~3347511713"
    const val TEST_BANNER_AD_UNIT_ID = "ca-app-pub-3940256099942544/6300978111"
    const val TEST_INTERSTITIAL_AD_UNIT_ID = "ca-app-pub-3940256099942544/1033173712"
    const val TEST_REWARDED_AD_UNIT_ID = "ca-app-pub-3940256099942544/5224354917"

    // +6 Hours reward duration in milliseconds
    const val REWARD_TIME_BONUS_MS = 21_600_000L

    private val initialized = AtomicBoolean(false)

    private var rewardedAd: RewardedAd? = null
    private var interstitialAd: InterstitialAd? = null

    private val _isRewardedReady = MutableStateFlow(false)
    val isRewardedReady: StateFlow<Boolean> = _isRewardedReady.asStateFlow()

    private val _isRewardedLoading = MutableStateFlow(false)
    val isRewardedLoading: StateFlow<Boolean> = _isRewardedLoading.asStateFlow()

    private val _isInterstitialReady = MutableStateFlow(false)
    val isInterstitialReady: StateFlow<Boolean> = _isInterstitialReady.asStateFlow()

    private var isInterstitialLoading = false

    fun initialize(context: Context) {
        val appContext = context.applicationContext
        if (initialized.compareAndSet(false, true)) {
            try {
                MobileAds.initialize(appContext) {
                    VpnRuntimeState.appendLog("INFO", "AdMob SDK initialized (test mode)")
                    loadRewardedAd(appContext)
                    loadInterstitialAd(appContext)
                }
            } catch (t: Throwable) {
                initialized.set(false)
                VpnRuntimeState.appendLog(
                    "WARN",
                    "AdMob init warning (${t.javaClass.simpleName}): ${t.message}"
                )
            }
        } else {
            if (rewardedAd == null) loadRewardedAd(appContext)
            if (interstitialAd == null) loadInterstitialAd(appContext)
        }
    }

    fun loadRewardedAd(context: Context) {
        val appContext = context.applicationContext
        if (_isRewardedLoading.value || rewardedAd != null) return
        _isRewardedLoading.value = true

        try {
            val request = AdRequest.Builder().build()
            RewardedAd.load(
                appContext,
                TEST_REWARDED_AD_UNIT_ID,
                request,
                object : RewardedAdLoadCallback() {
                    override fun onAdLoaded(ad: RewardedAd) {
                        rewardedAd = ad
                        _isRewardedLoading.value = false
                        _isRewardedReady.value = true
                    }

                    override fun onAdFailedToLoad(error: LoadAdError) {
                        rewardedAd = null
                        _isRewardedLoading.value = false
                        _isRewardedReady.value = false
                        VpnRuntimeState.appendLog(
                            "INFO",
                            "Rewarded ad unavailable: ${error.message}"
                        )
                    }
                }
            )
        } catch (t: Throwable) {
            rewardedAd = null
            _isRewardedLoading.value = false
            _isRewardedReady.value = false
            VpnRuntimeState.appendLog("WARN", "Rewarded ad load error: ${t.message}")
        }
    }

    /**
     * Shows the preloaded Rewarded Ad and invokes [onUserEarnedReward] ONLY when
     * AdMob fires its onUserEarnedReward callback. Automatically preloads the next
     * Rewarded Ad when dismissed or on failure.
     */
    fun showRewardedAd(
        activity: Activity,
        onUserEarnedReward: () -> Unit,
        onAdUnavailable: () -> Unit = {}
    ) {
        val appContext = activity.applicationContext
        val ad = rewardedAd
        if (ad == null) {
            _isRewardedReady.value = false
            loadRewardedAd(appContext)
            onAdUnavailable()
            return
        }

        rewardedAd = null
        _isRewardedReady.value = false

        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                loadRewardedAd(appContext)
            }

            override fun onAdFailedToShowFullScreenContent(adError: AdError) {
                VpnRuntimeState.appendLog(
                    "WARN",
                    "Rewarded ad failed to show: ${adError.message}"
                )
                loadRewardedAd(appContext)
                onAdUnavailable()
            }
        }

        try {
            ad.show(activity) { _ ->
                // Triggered ONLY after the user finishes watching the rewarded ad
                onUserEarnedReward()
            }
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Rewarded ad show error: ${t.message}")
            loadRewardedAd(appContext)
            onAdUnavailable()
        }
    }

    fun loadInterstitialAd(context: Context) {
        val appContext = context.applicationContext
        if (isInterstitialLoading || interstitialAd != null) return
        isInterstitialLoading = true

        try {
            val request = AdRequest.Builder().build()
            InterstitialAd.load(
                appContext,
                TEST_INTERSTITIAL_AD_UNIT_ID,
                request,
                object : InterstitialAdLoadCallback() {
                    override fun onAdLoaded(ad: InterstitialAd) {
                        interstitialAd = ad
                        isInterstitialLoading = false
                        _isInterstitialReady.value = true
                    }

                    override fun onAdFailedToLoad(error: LoadAdError) {
                        interstitialAd = null
                        isInterstitialLoading = false
                        _isInterstitialReady.value = false
                        VpnRuntimeState.appendLog(
                            "INFO",
                            "Interstitial ad unavailable: ${error.message}"
                        )
                    }
                }
            )
        } catch (t: Throwable) {
            interstitialAd = null
            isInterstitialLoading = false
            _isInterstitialReady.value = false
            VpnRuntimeState.appendLog("WARN", "Interstitial ad load error: ${t.message}")
        }
    }

    /**
     * Displays the preloaded Interstitial Ad right after Connect/Disconnect is tapped.
     * The caller should start/stop the VPN service independently so tunneling runs
     * smoothly in the background without blocking on the ad.
     */
    fun showInterstitialAd(activity: Activity) {
        val appContext = activity.applicationContext
        val ad = interstitialAd
        if (ad == null) {
            _isInterstitialReady.value = false
            loadInterstitialAd(appContext)
            return
        }

        interstitialAd = null
        _isInterstitialReady.value = false

        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                loadInterstitialAd(appContext)
            }

            override fun onAdFailedToShowFullScreenContent(adError: AdError) {
                loadInterstitialAd(appContext)
            }
        }

        try {
            ad.show(activity)
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Interstitial ad show error: ${t.message}")
            loadInterstitialAd(appContext)
        }
    }
}

tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/**
 * Anchored adaptive Banner Ad sized dynamically to the current screen width.
 */
@Composable
fun AdaptiveBannerAd(
    modifier: Modifier = Modifier,
    adUnitId: String = AdMobManager.TEST_BANNER_AD_UNIT_ID
) {
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    val adWidthDp = configuration.screenWidthDp.coerceAtLeast(320)

    val adSize = remember(adWidthDp) {
        AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(context, adWidthDp)
    }

    val adView = remember(adUnitId, adSize) {
        AdView(context).apply {
            this.adUnitId = adUnitId
            setAdSize(adSize)
            adListener = object : AdListener() {
                override fun onAdFailedToLoad(error: LoadAdError) {
                    VpnRuntimeState.appendLog("INFO", "Banner ad load failed: ${error.message}")
                }
            }
            try {
                loadAd(AdRequest.Builder().build())
            } catch (_: Throwable) {
            }
        }
    }

    DisposableEffect(adView) {
        onDispose {
            try {
                adView.destroy()
            } catch (_: Throwable) {
            }
        }
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 50.dp)
            .background(Color(0xFF0D141C)),
        contentAlignment = Alignment.Center
    ) {
        AndroidView(
            modifier = Modifier.fillMaxWidth(),
            factory = { adView }
        )
    }
}
