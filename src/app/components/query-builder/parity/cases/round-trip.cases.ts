/** Queries for the round trip XML, Parse, XML. A case without `expected` is already written as the renderer writes it. */
import { RoundTripCase } from '../case-types';

export const ROUND_TRIP_CASES: RoundTripCase[] = [
  {
    name: 'every node type',
    xml: `<fetch top="50">
  <entity name="account" alias="a">
    <all-attributes />
    <order attribute="name" descending="true" />
    <attribute name="name" alias="n" />
    <link-entity name="contact" from="contactid" to="primarycontactid" link-type="outer" alias="c">
      <attribute name="fullname" />
    </link-entity>
    <filter type="or">
      <condition attribute="name" operator="like" value="a%" />
      <condition attribute="statecode" operator="in">
        <value>0</value>
        <value uiname="Inactive" uitype="account">1</value>
      </condition>
      <filter>
        <condition entityname="c" attribute="fullname" operator="not-null" />
      </filter>
    </filter>
  </entity>
</fetch>`
  },
  {
    name: 'every attribute of every node type',
    xml: `<fetch top="1" count="2" returntotalrecordcount="true" aggregate="true" distinct="true" page="3" latematerialize="true" paging-cookie="cookie" datasource="retained" options="OptimizeForUnknown" version="1.0" utc-offset="1" mapping="logical" min-active-row-version="true" output-format="xml-platform" no-lock="true" useraworderby="true" aggregatelimit="10">
  <entity name="account" alias="a" enableprefiltering="true" prefilterparametername="p">
    <order entityname="c" attribute="name" alias="n" descending="true" />
    <attribute name="name" alias="n" aggregate="count" groupby="true" distinct="true" usertimezone="true" dategrouping="day" rowaggregate="CountChildren" build="1" addedby="user" />
    <link-entity name="contact" from="contactid" to="primarycontactid" link-type="outer" intersect="true" visible="true" alias="c" enableprefiltering="true" prefilterparametername="p" />
    <filter type="or" isquickfindfields="true" overridequickfindrecordlimitenabled="true" overridequickfindrecordlimitdisabled="true" hint="union">
      <condition entityname="c" attribute="name" operator="eq" value="1" valueof="description" column="name" aggregate="count" rowaggregate="CountChildren" alias="x" uiname="One" uitype="account" uihidden="1" />
    </filter>
  </entity>
</fetch>`
  },
  {
    name: 'comments where they are',
    xml: `<!-- before the fetch -->
<fetch>
  <!-- before the entity -->
  <entity name="account">
    <attribute name="name" /> <!-- after an attribute -->
    <!--
      a comment of two lines
    -->
    <filter>
      <condition attribute="name" operator="null" />
      <!-- inside a filter, after its last child -->
    </filter>
    <attribute name="description">
      <!-- inside a node without children -->
    </attribute>
  </entity>
</fetch>
<!-- after the fetch -->`,
    // Attributes sort before filters
    expected: `<!-- before the fetch -->
<fetch>
  <!-- before the entity -->
  <entity name="account">
    <attribute name="name" /> <!-- after an attribute -->
    <attribute name="description">
      <!-- inside a node without children -->
    </attribute>
    <!--
      a comment of two lines
    -->
    <filter>
      <condition attribute="name" operator="null" />
      <!-- inside a filter, after its last child -->
    </filter>
  </entity>
</fetch>
<!-- after the fetch -->`
  },
  {
    name: 'turned-off nodes, also one inside another',
    xml: `<fetch>
  <entity name="account">
    <!-- off: <order attribute="name" /> -->
    <!-- off: <attribute name="name" /> --> <!-- why it is off -->
    <!-- off:
      <filter type="or">
        <condition attribute="name" operator="eq" value="a" />
        <!-&#45; off: <condition attribute="name" operator="eq" value="b" /> -&#45;>
      </filter>
    -->
  </entity>
</fetch>`
  },
  {
    name: 'special characters in attributes',
    xml: `<fetch>
  <entity name="account">
    <filter>
      <condition attribute="name" operator="eq" value="A &amp; B &lt;C&gt; &quot;D&quot; 'E'" />
      <condition attribute="name" operator="eq" value="  spaces at the edges  " />
      <condition attribute="name" operator="eq" value="line&#10;break&#13;&#9;tab" />
      <condition attribute="name" operator="eq" value="Київ 🚀 &amp;amp;" />
      <!-- off: <condition attribute="name" operator="eq" value="a-&#45;b" /> -->
    </filter>
  </entity>
</fetch>`
  },
  {
    name: 'special characters in values',
    xml: `<fetch>
  <entity name="account">
    <filter>
      <condition attribute="name" operator="in">
        <value>A &amp; B &lt;C&gt; "D" 'E'</value>
        <value>  padded  </value>
        <value>first&#10;second</value>
        <value>&#10;a line break first</value>
        <value />
      </condition>
    </filter>
  </entity>
</fetch>`
  },
  {
    name: 'a query written in another way',
    xml: `<fetch   version='1.0'
   top='5'>
  <entity name='account'><filter><condition operator='eq' value='say "hi"' attribute='name'></condition></filter>
    <link-entity alias='c' to='primarycontactid' from='contactid' name='contact'></link-entity>
    <attribute name='name'></attribute><order descending='false' attribute='name'/><all-attributes></all-attributes>
  </entity>
</fetch>`,
    expected: `<fetch top="5" version="1.0">
  <entity name="account">
    <all-attributes />
    <order attribute="name" />
    <attribute name="name" />
    <link-entity name="contact" from="contactid" to="primarycontactid" alias="c" />
    <filter>
      <condition attribute="name" operator="eq" value="say &quot;hi&quot;" />
    </filter>
  </entity>
</fetch>`
  },
  {
    name: 'a value in a CDATA section',
    xml: `<fetch><entity name="account"><filter><condition attribute="name" operator="in"><value><![CDATA[ <a> & b ]]></value></condition></filter></entity></fetch>`,
    expected: `<fetch>
  <entity name="account">
    <filter>
      <condition attribute="name" operator="in">
        <value> &lt;a&gt; &amp; b </value>
      </condition>
    </filter>
  </entity>
</fetch>`
  },
  {
    name: 'attributes that say nothing, which are left out',
    xml: `<fetch aggregate="false" distinct="0" returntotalrecordcount="false" top="">
  <entity name="account" alias="">
    <attribute name="name" distinct="false" usertimezone="false" />
    <filter type="">
      <condition attribute="name" operator="null" value="" />
    </filter>
  </entity>
</fetch>`,
    expected: `<fetch>
  <entity name="account">
    <attribute name="name" usertimezone="false" />
    <filter>
      <condition attribute="name" operator="null" />
    </filter>
  </entity>
</fetch>`
  },
  {
    name: 'no groupby="false"',
    quirk: 'groupby="false" is an error on some attributes (see attributeAggregateRole) and is left out of the query',
    xml: `<fetch><entity name="account"><attribute name="name" groupby="false" /></entity></fetch>`,
    expected: `<fetch>
  <entity name="account">
    <attribute name="name" />
  </entity>
</fetch>`
  },
  {
    name: 'no empty valueof',
    quirk: 'an empty valueof is left out, so the error of the condition changes after the next Parse',
    xml: `<fetch><entity name="account"><filter><condition attribute="name" operator="eq" valueof="" /></filter></entity></fetch>`,
    expected: `<fetch>
  <entity name="account">
    <filter>
      <condition attribute="name" operator="eq" />
    </filter>
  </entity>
</fetch>`
  },
];
