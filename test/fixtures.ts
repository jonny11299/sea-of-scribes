/** The draft score.xml from the spec. */
export const DRAFT = `<score version="0.1">
  <tuning id="drop-d" strings="D2 A2 D3 G3 B3 E4"/>
  <track name="Guitar" tuning="drop-d">
    <measure time="23/16" group="8+8+7" bpm="140">
      <note dur="1/8" str="6" fret="0" accent="true"/>
      <tuplet n="3" m="2">
        <note dur="1/8" str="5" fret="2"/>
        <note dur="1/16" str="5" fret="4" tech="h"/>
        <note dur="1/16" str="5" fret="2" tech="p"/>
        <note dur="1/8" str="4" fret="0"/>
      </tuplet>
      <tuplet n="5" m="4">
        <note dur="1/16" str="3" fret="2"/>
        <tuplet n="3" m="2">
          <note dur="1/32" str="3" fret="4"/>
          <note dur="1/32" str="3" fret="5"/>
          <note dur="1/32" str="3" fret="4"/>
        </tuplet>
        <rest dur="1/16"/>
      </tuplet>
      <!-- ... -->
    </measure>
    <measure time="17/16" group="4+4+4+5"/>
  </track>
</score>`;
