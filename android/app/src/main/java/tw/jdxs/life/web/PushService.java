package tw.jdxs.life.web;

import com.google.androidbrowserhelper.trusted.DelegationService;

/** 網站推播改用「生活小幫手」的名義跳出來（要網域驗證過才會生效，沒驗證時照舊由 Chrome 顯示）。 */
public final class PushService extends DelegationService {
}
