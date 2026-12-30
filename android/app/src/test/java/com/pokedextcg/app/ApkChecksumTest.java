package com.pokedextcg.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import org.junit.Test;

public class ApkChecksumTest {
    @Test
    public void verifiesExpectedSha256AndRejectsMismatches() throws NoSuchAlgorithmException {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest("abc".getBytes(StandardCharsets.UTF_8));
        String expected = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

        assertTrue(ApkChecksum.matches(digest, expected));
        assertFalse(ApkChecksum.matches(digest, "0".repeat(64)));
        assertFalse(ApkChecksum.matches(digest, "not-a-checksum"));
    }
}
