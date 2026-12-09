import * as assert from "assert";
import {
    buildUsfmBody,
    convertHtmlToUsfm,
    type UsfmExportCell,
} from "../../../exportHandler/usfmBodyBuilder";

function verseCell(ref: string, html: string): UsfmExportCell {
    return {
        metadata: {
            type: "text",
            id: "test-cell-id",
            data: { globalReferences: [ref] },
        },
        value: html,
    };
}

/**
 * Covers issue #1047: a footnote added in the editor is stored as
 * <sup class="footnote-marker" data-footnote="...">N</sup>, and the plain USFM
 * export kept only the number N and dropped the footnote text.
 */
suite("USFM export - footnotes", () => {
    test("editor footnote becomes \\f + \\ft ...\\f* and the bare number is not exported", () => {
        const usfm = convertHtmlToUsfm(
            '<span>In the beginning<sup class="footnote-marker" data-footnote="&lt;p&gt;Or: When God began&lt;/p&gt;">1</sup> God created</span>'
        );
        assert.strictEqual(usfm, "In the beginning\\f + \\ft Or: When God began\\f* God created");
    });

    test("legacy footnote with raw HTML in the attribute keeps its text", () => {
        const usfm = convertHtmlToUsfm(
            '<span>the light<sup data-footnote="<p>Some manuscripts read day</p>" class="footnote-marker">2</sup>.</span>'
        );
        assert.strictEqual(usfm, "the light\\f + \\ft Some manuscripts read day\\f*.");
    });

    test("imported footnote with a reference keeps \\fr and \\ft", () => {
        const usfm = convertHtmlToUsfm(
            '<span>word<sup class="footnote-marker" data-footnote="&lt;span data-tag=&quot;fr&quot;&gt;1:1 &lt;/span&gt;&lt;span data-tag=&quot;ft&quot;&gt;Hebrew: bereshit&lt;/span&gt;">1</sup></span>'
        );
        assert.strictEqual(usfm, "word\\f + \\fr 1:1 \\ft Hebrew: bereshit\\f*");
    });

    test("a plain <sup> without a footnote is still exported as \\sup", () => {
        assert.strictEqual(convertHtmlToUsfm("<span>10<sup>th</sup></span>"), "10\\sup th\\sup*");
    });

    test("two footnotes in one verse are both exported, inside the \\v line", () => {
        const { body } = buildUsfmBody(
            [
                verseCell(
                    "GEN 1:1",
                    '<span>Alpha<sup class="footnote-marker" data-footnote="&lt;p&gt;first note&lt;/p&gt;">1</sup> beta<sup class="footnote-marker" data-footnote="&lt;p&gt;second note&lt;/p&gt;">2</sup></span>'
                ),
            ],
            {}
        );
        assert.ok(
            body.includes("\\v 1 Alpha\\f + \\ft first note\\f* beta\\f + \\ft second note\\f*"),
            body
        );
    });
});
