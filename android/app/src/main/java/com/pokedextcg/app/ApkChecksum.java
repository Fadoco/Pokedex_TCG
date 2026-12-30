package com.pokedextcg.app;

import java.util.regex.Pattern;

final class ApkChecksum {
    private static final Pattern SHA256 = Pattern.compile("^[a-fA-F0-9]{64}$");

    private ApkChecksum() {}

    static boolean isValidFormat(String value) {
        return value != null && SHA256.matcher(value).matches();
    }

    static boolean matches(byte[] digest, String expected) {
        if (!isValidFormat(expected)) return false;
        StringBuilder result = new StringBuilder(digest.length * 2);
        for (byte value : digest) result.append(String.format("%02x", value & 0xff));
        return result.toString().equalsIgnoreCase(expected);
    }
}
