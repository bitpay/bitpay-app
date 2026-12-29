package com.bitpay.wallet.utils

import kotlin.random.Random

object CommonUtils {

    fun generateRandomPinCode(): String =
        Random.nextInt(0, 10000).toString().padStart(4, '0')
}
