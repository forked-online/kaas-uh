package app.kaasu;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.Test;

public class SenderRulesTest {

    private static List<String[]> sharedCases() throws IOException {
        List<String[]> cases = new ArrayList<>();
        try (
            InputStream in = SenderRulesTest.class.getClassLoader().getResourceAsStream("sender-cases.tsv");
            BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))
        ) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (!line.isEmpty() && !line.startsWith("#")) cases.add(line.split("\t", 2));
            }
        }
        return cases;
    }

    private static String repeat(String text, int times) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < times; i++) out.append(text);
        return out.toString();
    }

    @Test
    public void coreNameMatchesTheCasesSharedWithJavaScript() throws IOException {
        List<String[]> cases = sharedCases();
        assertTrue(cases.size() > 30);
        for (String[] c : cases) {
            String expected = c[1].equals("-") ? null : c[1];
            assertEquals("address: " + c[0], expected, SenderRules.coreName(c[0]));
        }
    }

    @Test
    public void everyCoreNameCanBeApproved() throws IOException {
        for (String[] c : sharedCases()) {
            if (!c[1].equals("-")) assertNotNull(c[1], SenderRules.parseApproved(Collections.singletonList(c[1])));
        }
    }

    @Test
    public void coreNameTreatsNullAsNoSender() {
        assertNull(SenderRules.coreName(null));
    }

    @Test
    public void coreNameTakesAVeryLongHostileAddress() {
        assertNull(SenderRules.coreName(repeat("-", 1_000_000)));
    }

    @Test
    public void personalNumbersAreRecognised() {
        for (String number : Arrays.asList("9876543210", "+919876543210", "+91 98765 43210", "98765-43210")) {
            assertTrue(number, SenderRules.isPersonalNumber(number));
        }
        for (String name : Arrays.asList("VM-HDFCBK", "56161", "123456789", "HDFC1234567890")) {
            assertFalse(name, SenderRules.isPersonalNumber(name));
        }
    }

    @Test
    public void onlyApprovedCoreNamesMatch() {
        Set<String> approved = new HashSet<>(Collections.singletonList("HDFCBK"));
        assertTrue(SenderRules.isApproved(approved, "VM-HDFCBK"));
        assertTrue(SenderRules.isApproved(approved, "AD-HDFCBK-S"));
        assertFalse(SenderRules.isApproved(approved, "VM-SWIGGY"));
        assertFalse(SenderRules.isApproved(approved, "+919876543210"));
        assertFalse(SenderRules.isApproved(approved, null));
        assertFalse(SenderRules.isApproved(approved, ""));
    }

    @Test
    public void aPersonalNumberCanNeverBeApproved() {
        assertNull(SenderRules.parseApproved(Collections.singletonList("9876543210")));
    }

    @Test
    public void parseApprovedAcceptsCoreNames() {
        assertEquals(new HashSet<>(Arrays.asList("HDFCBK", "56161")), SenderRules.parseApproved(Arrays.asList("HDFCBK", "56161")));
    }

    @Test
    public void parseApprovedAcceptsTheMostItAllows() {
        List<String> names = new ArrayList<>();
        for (int i = 0; i < SenderRules.MAX_SENDERS; i++) names.add("S" + i);
        assertNotNull(SenderRules.parseApproved(names));
    }

    @Test
    public void parseApprovedRejectsBadLists() {
        List<String> tooMany = new ArrayList<>();
        for (int i = 0; i <= SenderRules.MAX_SENDERS; i++) tooMany.add("S" + i);
        assertNull(SenderRules.parseApproved(null));
        assertNull(SenderRules.parseApproved(Collections.emptyList()));
        assertNull(SenderRules.parseApproved(tooMany));
        assertNull(SenderRules.parseApproved(Collections.singletonList(repeat("A", SenderRules.MAX_NAME_LENGTH + 1))));
        assertNull(SenderRules.parseApproved(Collections.singletonList("VM-HDFCBK")));
        assertNull(SenderRules.parseApproved(Collections.singletonList("")));
        assertNull(SenderRules.parseApproved(Collections.singletonList(5)));
        assertNull(SenderRules.parseApproved(Collections.singletonList(null)));
    }

    @Test
    public void listingSendersNeverAsksForTheBodyColumn() {
        assertFalse(Arrays.asList(SenderRules.SENDER_COLUMNS).contains("body"));
    }

    @Test
    public void matchingSendersNeverAsksForTheBodyColumn() {
        assertFalse(Arrays.asList(SenderRules.MATCH_COLUMNS).contains("body"));
    }

    @Test
    public void tallyCountsByCoreNameAndDropsPersonalNumbers() {
        SenderRules.Tally tally = new SenderRules.Tally();
        tally.add("VM-HDFCBK");
        tally.add("AD-HDFCBK-S");
        tally.add("VM-SWIGGY");
        tally.add("+919876543210");
        tally.add(null);
        assertEquals(2, tally.counts().size());
        assertEquals(Integer.valueOf(2), tally.counts().get("HDFCBK"));
        assertEquals(Integer.valueOf(1), tally.counts().get("SWIGGY"));
        assertFalse(tally.truncated());
    }

    @Test
    public void tallyIsBoundedButKeepsCountingKnownSenders() {
        SenderRules.Tally tally = new SenderRules.Tally();
        for (int i = 0; i < SenderRules.MAX_SENDERS + 10; i++) tally.add("S" + i);
        tally.add("S0");
        assertEquals(SenderRules.MAX_SENDERS, tally.counts().size());
        assertEquals(Integer.valueOf(2), tally.counts().get("S0"));
        assertTrue(tally.truncated());
    }

    @Test
    public void bodiesAreBounded() {
        assertEquals("", SenderRules.boundedBody(null));
        assertEquals("short", SenderRules.boundedBody("short"));
        assertEquals(SenderRules.MAX_BODY_LENGTH, SenderRules.boundedBody(repeat("x", SenderRules.MAX_BODY_LENGTH + 1)).length());
    }
}
