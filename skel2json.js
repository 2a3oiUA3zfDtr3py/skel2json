"use strict";
const fs = require("fs");
const hex_table = '0123456789abcdef'.split('');
const version_regex = new RegExp(/^4\.0\./);
const json_name_table = new Object();
let time_scale = 1.0;
let size_scale = 1.0;
let verbosely = false;
let position = 0;

function usage() {
	console.error("node skel2json.js (options) [file.skel]");
	console.error("-v : execute with no truncating unnecessary values");
	console.error("-t number : scaling time");
	console.error("-s number : scaling size");
	process.exit(1);
}

if (process.argv.length < 3) {
	usage();
}

for (let i = 2; i < process.argv.length - 1;) {
	const rn1 = new RegExp(/^[1-9]\d*$/);
	const rn2 = new RegExp(/^[1-9]\d*\.\d+$/);
	const rn3 = new RegExp(/^0\.\d+$/);
	if ("-v" === process.argv[i]) {
		verbosely = true;
	} else if ("-t" === process.argv[i] && i + 2 < process.argv.length) {
		i++;
		if (rn1.test(process.argv[i]) || rn2.test(process.argv[i]) || rn3.test(process.argv[i])) {
			time_scale = parseFloat(process.argv[i]);
		} else {
			usage();
		}
	} else if ("-s" === process.argv[i] && i + 2 < process.argv.length) {
		i++;
		if (rn1.test(process.argv[i]) || rn2.test(process.argv[i]) || rn3.test(process.argv[i])) {
			size_scale = parseFloat(process.argv[i]);
		} else {
			usage();
		}
	} else {
		usage();
	}
	i++;
}

const skel = (function(){
	try {
		const buffer = fs.readFileSync(process.argv[process.argv.length - 1]);
		return buffer;
	} catch (err) {
		return null;
	}
})();

if (skel === null) {
	usage();
}

let nonessential = 0;
const strings_array = new Array(0);
const event_name_array = new Array(0);
const json = new Object();

function nop () {
	return;
}

function readByte() {
	const val = skel.readUInt8(position);
	position += 1;
	return val;
}

function readSByte() {
	const val = skel.readInt8(position);
	position += 1;
	return val;
}

function readBoolean () {
	return readByte() != 0;
}

function readShort () {
	const val = skel.readInt16BE(position);
	position += 2;
	return val;
}

function readShortArray(n) {
	const tmp = new Array(n);
	for (let i = 0; i < n; i++) {
		tmp[i] = readShort();
	}
	return tmp;
}

function readInt () {
	const val = skel.readInt32BE(position);
	position += 4;
	return val;
}

function readUInt () {
	const val = skel.readUInt32BE(position);
	position += 4;
	return val;
}

function readVarint (optimizePositive) {
	let val = 0;
	for (let i = 0; i < 5; i++) {
		let b = readByte();
		val |= (b & 0x7f) << (7 * i);
		if (!(b & 0x80)) {
			break;
		}
	}
	if (!optimizePositive) {
		val = (val >> 1) ^ (-(val & 1));
	}
	return val;
}

function readVarintArray (n) {
	const tmp = new Array(n);
	for (let i = 0; i < n; i++) {
		tmp[i] = readVarint(true);
	}
	return tmp;
}

function readFloat () {
	const val = skel.readFloatBE(position);
	position += 4;
	return val;
}

function readFloatArray(n, s = 1.0) {
	const tmp = new Array(n);
	for (let i = 0; i < n; i++) {
		tmp[i] = s * readFloat();
	}
	return tmp;
}

function readShortLengthedArray() {
	const len = readVarint(true);
	return readShortArray(len);
}

function readString () {
	const len = readVarint(true);
	if (len == 0) {
		return null;
	}
	if (len == 1) {
		return "";
	}
	let str = skel.toString('utf8', position, position + len - 1);
	position += len - 1;
	return str;
}

function readStringRef() {
	const index = readVarint(true);
	if (index) {
		return strings_array[index - 1];
	}
	return null;
}

function getName (s, f = true, bias = 0) {
	const pos = readVarint(f) + bias;
	if (Object.hasOwn(json_name_table, s)) {
		if (json_name_table[s].length <= pos)
			console.error([json_name_table[s], s, pos, json_name_table[s].length]);
		return json_name_table[s][pos];
	}
	if (Object.hasOwn(json, s) && Array.isArray(json[s])) {
		json_name_table[s] = new Array(json[s].length);
		for (let i = 0; i < json[s].length; i++)
			json_name_table[s][i] = json[s][i]["name"];
	} else {
		const a = null;
		a[0] = 1;
		console.error("error @ getName");
		process.exit(1);
	}
	return json_name_table[s][pos];
}

function getNameLengthedArray (s, f1 = true, f2 = true) {
	const len = readVarint(f1);
	if (len == 0)
		return null;
	const elm = new Array(len);
	for (let i = 0; i < len; i++) {
		elm[i] = getName(s, f2);
	}
	return elm;
}

function readHex(len) {
	let str = '';
	for (let i = 0; i < len; i++) {
		let c = readByte() & 0xff;
		str += hex_table[c >> 4];
		str += hex_table[c & 0x0f];
	}
	return str;
}

function readColor () {
	return readHex(4);
}

function readRGB () {
	return readHex(3);
}

function readAlpha () {
	return readHex(1);
}

function readDrawOrder (elm) {
	const m = readVarint(true);
	const arr = new Array(m);
	for (let i = 0; i < m; i++) {
		arr[i] = new Object();
		arr[i]["slot"] = getName("slots");
		arr[i]["offset"] = readVarint(true);
	}
	if (m)
		elm["offsets"] = arr;
	return;
}


function setByte(e, n, d) {
	const v = readByte();
	if (d != v || verbosely) {
		e[n] = v;
	}
	return;
}

function setSByte(e, n, d) {
	const v = readSByte();
	if (d != v || verbosely) {
		e[n] = v;
	}
	return;
}

function setBoolean(e, n, d) {
	const v = readBoolean();
	if (d != v || verbosely) {
		e[n] = v;
	}
	return;
}

function setInt(e, n, d) {
	const v = readInt();
	if (d != v || verbosely) {
		e[n] = v;
	}
	return;
}

function setVarint(e, n, d, f) {
	const v = readVarint(f);
	if (d != v || verbosely) {
		e[n] = v;
	}
	return;
}

function setFloat(e, n, d, s = 1.0) {
	const v = s * readFloat();
	if (d != v || verbosely) {
		e[n] = v;
	}
	return;
}

function setColor(e, n, d) {
	const v = readColor();
	if (d != v || verbosely) {
		e[n] = v;
	}
	return;
}


function setValue(e, n, v, d) {
	if (d != v || verbosely) {
		e[n] = v;
	}
	return;
}

function read_cell (name, fp) {
	const e = new Object();
	e["name"] = name;
	for (let i = 0; i < fp.length; i++)
		fp[i](e);
	return e;
}

function setBezier (type, e, num, t, s) {
	switch (type) {
		case 1: {
			e["curve"] = "stepped";
			return;
		}
		case 2: {
			e["curve"] = new Array(4 * num);
				for (let i = 0; i < num; i++) {
				e["curve"][4 * i + 0] = readFloat() * t;
				e["curve"][4 * i + 1] = readFloat() * s;
				e["curve"][4 * i + 2] = readFloat() * t;
				e["curve"][4 * i + 3] = readFloat() * s;
			}
			return;
		}
	}
}

function struct_optimizer (elm) {
	const type = Object.prototype.toString.call(elm).slice(8, -1);
	if (type  == "Object") {
		const tmp = new Object();
		let f = false;
		Object.keys(elm).forEach(key => {
			const p = struct_optimizer(elm[key]);
			if (p !== null) {
				f = true;
				tmp[key] = p
			}
		});
		if (f)
			return tmp;
		else
			return null;
	} else if (type == "Array") {
		const tmp = new Array(elm.length);
		let f = false;
		for (i = 0; i < tmp.length; i++) {
			tmp[i] = struct_optimizer(elm[i]);
			if (p !== null)
				f = true;
		}
		if (f)
			return tmp;
		else
			return null;
	}
	return elm;
}

const version = (function () {
	const version_regex1 = new RegExp(/^\d+$/);
	const version_regex2 = new RegExp(/^\d+/);
	const version_supported = {
		"3.1" : 1, "3.4" : 1, "3.5" : 1, "3.6" : 1, "3.7" : 1, "3.8" : 1,
		"4.0" : 1, "4.1" : 1, "4.2" : 1, "4.3" : 1
	}

	const s_4x = s4x();
	const s_3x = s3x();

	if (s_4x == "" && s_3x == "") {
		console.error("unsupported file.");
		process.exit(1);
		return null;
	}
	if (s_4x != "" && s_3x != "") {
		console.error("someting wrong.");
		process.exit(1);
		return null;
	}

	const verstion_strings = s_4x + s_3x;

	if (Object.hasOwn(version_supported, verstion_strings)) {
		return verstion_strings;
	}
	console.error("unsupported version.");
	process.exit(1);
	return null;

	function s4x () {
		//avoiding read a non-utf8 charactor
		position = 8;
		const len = readVarint(true);
		if (len + position >= skel.length || len > 12 || len < 5)
			return "";
		for (let i = 0; i < len - 1; i++) {
			if (!is_version_charactor(readByte())) {
				return "";
			}
		}
		position = 8;
		const str = readString();
		const arr = str.split(".");
		if (arr.length < 3 || arr[0] !== "4" || !version_regex1.test(arr[1]) || !version_regex2.test(arr[2]))
			return "";
		return arr[0] + "." + arr[1];
	}
	function s3x () {
		//avoiding read a non-utf8 charactor
		position = 0;
		const h_len = readVarint(true);
		if (h_len + position >= skel.length || h_len > 128)
			return "";
		for (let i = 0; i < h_len - 1; i++) {
			if (!is_base64_charactor(readByte())) {
				return "";
			}
		}
		const v_pos = position;
		const v_len = readVarint(true);
		if (v_len + position >= skel.length || v_len > 12 || v_len < 5)
			return "";
		for (let i = 0; i < v_len - 1; i++) {
			if (!is_version_charactor(readByte())) {
				return "";
			}
		}
		position = v_pos;
		const str = readString();
		const arr = str.split(".");
		if (arr.length < 3 || arr[0] !== "3" || !version_regex1.test(arr[1]) || !version_regex2.test(arr[2]))
			return "";
		return arr[0] + "." + arr[1];
	}
	function is_version_charactor (b) {
		const x = b & 0xff;
		if (0x20 <= x && x <= 0x7e)
			return true;
		return false;
	}
	function is_base64_charactor (b) {
		const x = b & 0xff;
		if (0x30 <= x && x <= 0x39)
			return true;
		if (0x41 <= x && x <= 0x5a)
			return true;
		if (0x61 <= x && x <= 0x7a)
			return true;
		if (0x2b == x || 0x2f == x || 0x3d == x)
			return true;
		return false;
	}
})();

const get_string = (function () {
	const t = {
		"3.1" : readString, "3.4" : readString, "3.5" : readString,
		"3.6" : readString, "3.7" : readString,
		"3.8" : readStringRef, "4.0" : readStringRef, "4.1" : readStringRef,
		"4.2" : readStringRef, "4.3" : readStringRef
	}
	return t[version];
})();

const setCurve = (function () {
	const f_list = {
		"3.4" : s_3a, "3.5" : s_3a, "3.6" : s_3a, "3.7" : s_3a, "3.8" : s_3b,
		"4.0" : s_4a, "4.1" : s_4a, "4.2" : s_4a, "4.3" : s_4a
	}

	return f_list[version];
	function s_4a (e, num, s = 1.0) {
		setBezier(readByte(), e, num, time_scale, size_scale);
	}
	function s_3a (e, num, s = 1.0) {
		setBezier(readByte(), e, 1, 1.0, 1.0);
	}
	function s_3b (e, num, s = 1.0) {
		const type = readByte();
		switch (type) {
			case 1: {
				e["curve"] = "stepped";
				return;
			}
			case 2: {
				e["curve"] = readFloat();
				setFloat(e, "c2", 0.0);
				setFloat(e, "c3", 1.0);
				setFloat(e, "c4", 1.0);
				return;
			}
		}
	}
})();

const ifSetCurve = (function () {
	const f_list = {
		"3.4" : f1, "3.5" : f1, "3.6" : f1, "3.7" : f1, "3.8" : f1,
		"4.0" : f2, "4.1" : f2, "4.2" : f2, "4.3" : f2
	}
	return f_list[version];
	function f1 (e, i, len, n) {
		if (i != len - 1)
			setCurve(e[i]);
	}
	function f2 (e, i, len, n) {
		if (i)
			setCurve(e[i - 1], n);
	}
})();

const setTime = (function () {
	const f_list = {
		"3.4" : f1, "3.5" : f1, "3.6" : f1, "3.7" : f1, "3.8" : f2,
		"4.0" : f2, "4.1" : f2, "4.2" : f2, "4.3" : f2
	}
	return f_list[version];
	function f1 (elm) {
		elm["time"] = readFloat() * time_scale;
	}
	function f2 (elm) {
		setFloat(elm, "time", 0.0, time_scale);
	}
})();

const setTimeline1 = (function () {
	const f_list = {
		"3.4" : f1, "3.5" : f1, "3.6" : f1, "3.7" : f1, "3.8" : f1,
		"4.0" : f2, "4.1" : f2, "4.2" : f2, "4.3" : f2
	}
	return f_list[version];

	function f1 (len, name1, def_v, s = 1.0) {
		const elm = new Array(len);
		for (let i = 0; i < len; i++) {
			elm[i] = new Object();
			setTime(elm[i]);
			setFloat(elm[i], name1, def_v, s);
			ifSetCurve(elm, i, len, 1);
		}
		return elm;
	}
	function f2 (len, name1, def_v, s = 1.0) {
		return f1(len, "value", def_v, s);
	}
})();

const setTimeline2 = function (len, name1, name2, def_v, s = 1.0) {
	const elm = new Array(len);
	for (let i = 0; i < len; i++) {
		elm[i] = new Object();
		setTime(elm[i]);
		setFloat(elm[i], name1, def_v, s);
		setFloat(elm[i], name2, def_v, s);
		ifSetCurve(elm, i, len, 2);
	}
	return elm;
};

//start reading.
position = 0;
//skeleton
(function () {
	const hv_list = {
		"3.1" : rd_h3, "3.4" : rd_h3, "3.5" : rd_h3, "3.6" : rd_h3, "3.7" : rd_h3, "3.8" : rd_h3,
		"4.0" : rd_h4, "4.1" : rd_h4, "4.2" : rd_h4, "4.3" : rd_h4
	}
	const xy_list = {
		"3.1" : nop, "3.4" : nop, "3.5" : nop, "3.6" : nop, "3.7" : nop, "3.8" : rd_xy,
		"4.0" : rd_xy, "4.1" : rd_xy, "4.2" : rd_xy, "4.3" : rd_xy
	}
	const wh_list = {
		"3.1" : rd_wh, "3.4" : rd_wh, "3.5" : rd_wh, "3.6" : rd_wh, "3.7" : rd_wh, "3.8" : rd_wh,
		"4.0" : rd_wh, "4.1" : rd_wh, "4.2" : rd_wh, "4.3" : rd_wh
	}
	const rs_list = {
		"3.1" : nop, "3.4" : nop, "3.5" : nop, "3.6" : nop, "3.7" : nop, "3.8" : nop,
		"4.0" : nop, "4.1" : nop, "4.2" : rs, "4.3" : rs
	}
	const nonessential_list = {
		"3.1" : non1, "3.4" : non1, "3.5" : non2, "3.6" : non2, "3.7" : non3, "3.8" : non3,
		"4.0" : non3, "4.1" : non3, "4.2" : non3, "4.3" : non3
	}
	const elm = new Object();

	hv_list[version]();
	xy_list[version]();
	wh_list[version]();
	rs_list[version]();
	nonessential_list[version]();
	json["skeleton"] = elm;
	return;

	function rd_h3() {
		elm["hash"] = readString();
		elm["spine"] = readString();
		return;
	}
	function rd_h4() {
		const tbl = 'AgQwIoY4EkU0Msc8CiSyKqa6GmW2Oue+BhRxJpZ5FlV1Ntd9DjTzLrb7HnX3Pvf/'.split('');
		const m = BigInt(0x3f);
		let s = BigInt(0);
		let h = "";
		for (let i = 0; i < 8; i++)
			s += BigInt(bit_revers(readByte() & 0xff)) << BigInt(8 * i);
		for (let i = 0; i < 11; i++) {
			h += tbl[ Number (s & m)];
			s = s >> 6n;
		}
		elm["hash"] = h;
		elm["spine"] = readString();
		return;
		function bit_revers(b) {
			let r = b;
			r = ((r & 0xaa) >> 1) | ((r & 0x55) << 1);
			r = ((r & 0xcc) >> 2) | ((r & 0x33) << 2);
			r = ((r & 0xf0) >> 4) | ((r & 0x0f) << 4);
			return r;
		}
	}
	function rd_xy() {
		elm["x"] = readFloat();
		elm["y"] = readFloat();
		return;
	}
	function rd_wh() {
		elm["width"] = readFloat();
		elm["height"] = readFloat();
		return;
	}
	function rs () {
		setFloat(elm, "referenceScale", 100.0, size_scale);
		return;
	}
	function non1 () {
		nonessential = readBoolean();
		if (nonessential) {
			elm["images"] = readString();
		}
		return;
	}
	function non2 () {
		nonessential = readBoolean();
		if (nonessential) {
			elm["fps"] = readFloat();
			elm["images"] = readString();
		}
		return;
	}
	function non3 () {
		nonessential = readBoolean();
		if (nonessential) {
			elm["fps"] = readFloat();
			elm["images"] = readString();
			elm["audio"] = readString();
		}
		return;
	}
})();

//strings
(function () {
	const fp = {
		"3.1" : nop, "3.4" : nop, "3.5" : nop, "3.6" : nop, "3.7" : nop,
		"3.8" : f, "4.0" : f, "4.1" : f, "4.2" : f, "4.3" : f
	};
	fp[version]();
	return;
	function f () {
		const n = readVarint(true);
		for (let i = 0; i < n; i++)
			strings_array.push(readString());
	}
})();

//bones
(function () {
	const s_tbl = ["normal", "onlyTranslation", "noRotationOrReflection", "noScale", "noScaleOrReflection"];
	const fp = {
		"3.1" : [g1, nop],
		"3.4" : [g2, f1],
		"3.5" : [g2, f2], "3.6" : [g2, f2], "3.7" : [g2, f2],
		"3.8" : [g2, f3], "4.0" : [g2, f3], "4.1" : [g2, f3],
		"4.2" : [g2, f4],
		"4.3" : [g2, f5]
	};
	const n = readVarint(true);
	const elm = new Array(n);
	const tmp = new Array(n);
	for (let i = 0; i < n; i++) {
		elm[i] = new Object();
		elm[i]["name"] = readString();
		if (i) {
			tmp[i] = readVarint(true);
			elm[i]["parent"] = "";
		} else {
			tmp[i] = -1;
		}
		fp[version][0](elm[i]);
		fp[version][1](elm[i]);
	}
	for (let i = 0; i < n; i++) {
		if (tmp[i] >= 0) {
			elm[i]["parent"] = elm[tmp[i]]["name"];
		}
	}
	json["bones"] = elm;
	return;
	function g1 (e) {
		setFloat(e, "x", 0.0, size_scale);
		setFloat(e, "y", 0.0, size_scale);
		setFloat(e, "scaleX", 1.0);
		setFloat(e, "scaleY", 1.0);
		setFloat(e, "rotation", 0.0);
		setFloat(e, "length", 0.0, size_scale);
		setBoolean(e, "inheritScale", true);
		setBoolean(e, "inheritRotation", true);
		if (nonessential) setColor(e, "color", "9b9b9bff");
		return;
	}
	function g2 (e) {
		setFloat(e, "rotation", 0.0);
		setFloat(e, "x", 0.0, size_scale);
		setFloat(e, "y", 0.0, size_scale);
		setFloat(e, "scaleX", 1.0);
		setFloat(e, "scaleY", 1.0);
		setFloat(e, "shearX", 0.0);
		setFloat(e, "shearY", 0.0);
		return;
	}
	function f1 (e) {
		setFloat(e, "length", 0.0, size_scale);
		setBoolean(e, "inheritRotation", true);
		setBoolean(e, "inheritScale", true);
		if (nonessential) setColor(e, "color", "9b9b9bff");
		return;
	}
	function f2 (e) {
		setFloat(e, "length", 0.0, size_scale);
		setValue(e, "transform", s_tbl[readVarint(true)], "normal");
		if (nonessential) setColor(e, "color", "9b9b9bff");
		return;
	}
	function f3 (e) {
		setFloat(e, "length", 0.0, size_scale);
		setValue(e, "transform", s_tbl[readVarint(true)], "normal");
		setBoolean(e, "skin", false);
		if (nonessential) setColor(e, "color", "9b9b9bff");
		return;
	}
	function f4 (e) {
		setFloat(e, "length", 0.0, size_scale);
		setValue(e, "inherit", s_tbl[readByte(true)], "normal");
		setBoolean(e, "skin", false);
		if (nonessential) {
			setColor(e, "color", "9b9b9bff");
			setValue(e, "icon", readString(), null);
			setBoolean(e, "visible", true);
		}
		return;
	}
	function f5 (e) {
		setValue(e, "inherit", s_tbl[readByte(true)], "normal");
		setFloat(e, "length", 0.0, size_scale);
		setBoolean(e, "skin", false);
		if (nonessential) {
			setColor(e, "color", "9b9b9bff");
			setValue(e, "icon", readString(), null);
			setFloat(e, "iconSize", 1.0, size_scale);
			setFloat(e, "iconRotation", 0.0);
			setBoolean(e, "visible", true);
		}
		return;
	}
})();

//constrain and slots
(function () {
	const position_table = ["fixed", "percent"];
	const spacing_table = ["length", "fixed", "percent", "proportional"];
	const rotate_table = ["tangent", "chain", "chainScale"];
	const st_tbl = {
		"3.1" : ["ik", "transform", "slots"],
		"3.4" : ["slots", "ik", "transform", "path"],
		"3.5" : ["slots", "ik", "transform", "path"],
		"3.6" : ["slots", "ik", "transform", "path"],
		"3.7" : ["slots", "ik", "transform", "path"],
		"3.8" : ["slots", "ik", "transform", "path"],
		"4.0" : ["slots", "ik", "transform", "path"],
		"4.1" : ["slots", "ik", "transform", "path"],
		"4.2" : ["slots", "ik", "transform", "path", "physics"],
		"4.3" : ["slots", "constraints"]
	};
	const read_chanks = {
		"slots" : read_slots_chank, "ik" : read_ik_chank, "transform" : read_transform_chank,
		"path" : read_path_chank, "physics" : read_physics_chank, "constraints" : read_constraints_chank
	}
	for (let i = 0; i < st_tbl[version].length; i++) {
		const key = st_tbl[version][i];
		json[key] = read_chanks[key]();
	}

	function read_slots_chank () {
		const tbl = ["normal", "additive", "multiply", "screen"];
		const fp = {
			"3.1" : [nop, a1, nop], "3.4" : [nop, a1, nop], "3.5" : [nop, a1, nop],
			"3.6" : [d1, a1, nop], "3.7" : [d1, a1, nop],
			"3.8" : [d1, a2, nop], "4.0" : [d1, a2, nop], "4.1" : [d1, a2, nop],
			"4.2" : [d1, a2, v1], "4.3" : [d1, a2, v1]
		};
		const n = readVarint(true);
		const elm = new Array(n);

		for (let i = 0; i < n; i++) {
			elm[i] = new Object();
			elm[i]["name"] = readString();
			elm[i]["bone"] = getName("bones");
			setColor(elm[i], "color", "ffffffff");
			fp[version][0](elm[i]);
			fp[version][1](elm[i]);
			setValue(elm[i], "blend", tbl[readVarint(true)], "normal");
			fp[version][2](elm[i]);
		}

		return elm;
		function d1 (e) {
			readAlpha();
			const rgb = readRGB();
			setValue(e, "dark", rgb, "ffffff");
			return;
		}
		function a1 (e) {
			setValue(e, "attachment", readString(), null);
			return;
		}
		function a2 (e) {
			setValue(e, "attachment", readStringRef(), null);
			return;
		}
		function v1 (e) {
			if (nonessential)
				setBoolean(e, "visible", true);
			return;
		}
	}
	function read_ik_chank () {
		const n = readVarint(true);
		const elm = new Array(n);
		const ik_function_list = {
			"3.1" : [fn_04, fn_05],
			"3.4" : [fn_04, fn_05],
			"3.5" : [fn_01, fn_04, fn_05],
			"3.6" : [fn_01, fn_04, fn_05],
			"3.7" : [fn_01, fn_04, fn_05, fn_06],
			"3.8" : [fn_02, fn_03, fn_04, fn_07],
			"4.0" : [fn_02, fn_03, fn_04, fn_07],
			"4.1" : [fn_02, fn_03, fn_04, fn_07],
			"4.2" : [fn_02, fn_04, fn_08]
		};

		for (let i = 0; i < n; i++) {
			const name = readString();
			elm[i] = read_cell(name, ik_function_list[version]);
		}
		return elm;

		function fn_01 (e) {
			setVarint(e, "order", null, true);
			return;
		}
		function fn_02 (e) {
			setVarint(e, "order", 0, true);
			return;
		}
		function fn_03 (e) {
			setBoolean(e, "skin", false);
			return;
		}
		function fn_04 (e) {
			setValue(e, "bones", getNameLengthedArray("bones"), null);
			e["target"] = getName("bones");
			return;
		}
		function fn_05 (e) {
			setFloat(e, "mix", 1.0);
			setValue(e, "bendPositive", (readSByte() < 0)? false : true, true);
			return;
		}
		function fn_06 (e) {
			setBoolean(e, "compress", false);
			setBoolean(e, "stretch", false);
			setBoolean(e, "uniform", false);
			return;
		}
		function fn_07 (e) {
			setFloat(e, "mix", 1.0);
			setFloat(elm, "softness", 0.0, size_scale);
			setValue(e, "bendPositive", (readSByte() < 0)? false : true, true);
			setBoolean(e, "compress", false);
			setBoolean(e, "stretch", false);
			setBoolean(e, "uniform", false);
			return;
		}
		function fn_08 (e) {
			const flags = readByte();
			setValue(e, "skin", (flags & 0x01) == 0x01, false);
			setValue(e, "bendPositive", (flags & 0x02) == 0x02, true);
			setValue(e, "compress", (flags & 0x04) == 0x04, false);
			setValue(e, "stretch", (flags & 0x08) == 0x08, false);
			setValue(e, "uniform", (flags & 0x10) == 0x10, false);
			setValue(e, "mix", ((flags & 0x60) == 0x60)? readFloat() : 0.0, 1.0);
			setValue(e, "softness", ((flags & 0x80) == 0x80)? size_scale * readFloat() : 0.0, 0.0);
			return;
		}
	}
	function read_transform_chank () {
		const n = readVarint(true);
		const elm = new Array(n);
		const transform_function_list = {
			"3.1" : [fn_01],
			"3.4" : [fn_02, fn_03, fn_04],
			"3.5" : [fn_05, fn_02, fn_03, fn_04],
			"3.6" : [fn_05, fn_02, fn_07, fn_03, fn_04],
			"3.7" : [fn_05, fn_02, fn_07, fn_03, fn_04],
			"3.8" : [fn_06, fn_08, fn_02, fn_07, fn_03, fn_04],
			"4.0" : [fn_06, fn_08, fn_02, fn_07, fn_03, fn_09],
			"4.1" : [fn_06, fn_08, fn_02, fn_07, fn_03, fn_09],
			"4.2" : [fn_06, fn_02, fn_10],
		};

		for (let i = 0; i < n; i++) {
			const name = readString();
			elm[i] = read_cell(name, transform_function_list[version]);
		}
		return elm;

		function fn_01 (e) {
			e["bone"] = getName("bones");
			e["target"] = getName("bones");
			setFloat(e, "translateMix", 1.0);
			setFloat(e, "x", 0.0, size_scale);
			setFloat(e, "y", 0.0, size_scale);
			return;
		}
		function fn_02 (e) {
			setValue(e, "bones", getNameLengthedArray("bones"), null);
			e["target"] = getName("bones");
			return;
		}
		function fn_03 (e) {
			setFloat(e, "rotation", 0.0);
			setFloat(e, "x", 0.0, size_scale);
			setFloat(e, "y", 0.0, size_scale);
			setFloat(e, "scaleX", 0.0);
			setFloat(e, "scaleY", 0.0);
			setFloat(e, "shearY", 0.0);
			return;
		}
		function fn_04 (e) {
			setFloat(e, "rotateMix", 1.0);
			setFloat(e, "translateMix", 1.0);
			setFloat(e, "scaleMix", 1.0);
			setFloat(e, "shearMix", 1.0);
			return;
		}
		function fn_05 (e) {
			setVarint(e, "order", null, true);
			return;
		}
		function fn_06 (e) {
			setVarint(e, "order", 0, true);
			return;
		}
		function fn_07 (e) {
			setBoolean(e, "local", false);
			setBoolean(e, "relative", false);
			return;
		}
		function fn_08 (e) {
			setBoolean(e, "skin", false);
			return;
		}
		function fn_09 (e) {
			setFloat(e, "mixRotate", 1.0);
			const mixX = readFloat(); const mixY = readFloat();
			const mixScaleX = readFloat(); const mixScaleY = readFloat();
			setValue(e, "mixX", mixX, 1.0);
			setValue(e, "mixY", mixY, mixX);
			setValue(e, "mixScaleX", mixScaleX, 1.0);
			setValue(e, "mixScaleY", mixScaleY, mixScaleX);
			setFloat(e, "mixShearY", 1.0);
			return;
		}
		function fn_10 (e) {
			let flags = readByte();
			setValue(e, "skin", (flags & 0x01) == 0x01, false);
			setValue(e, "local", (flags & 0x02) == 0x02, false);
			setValue(e, "relative", (flags & 0x04) == 0x04, false);
			setValue(e, "rotation", (flags & 0x08)? readFloat() : 0.0, 0.0);
			setValue(e, "x", (flags & 0x10)? size_scale * readFloat() : 0.0, 0.0);
			setValue(e, "y", (flags & 0x20)? size_scale * readFloat() : 0.0, 0.0);
			setValue(e, "scaleX", (flags & 0x40)? readFloat() : 0.0, 0.0);
			setValue(e, "scaleY", (flags & 0x80)? readFloat() : 0.0, 0.0);
			flags = readByte();
			setValue(e, "shearY", (flags & 0x01)? readFloat() : 0.0, 0.0);
			setValue(e, "mixRotate", (flags & 0x02)? readFloat() : 0.0, 1.0);
			const mixX = (flags & 0x04)? readFloat() : 0.0;
			const mixY = (flags & 0x08)? readFloat() : 0.0;
			const mixScaleX = (flags & 0x10)? readFloat() : 0.0;
			const mixScaleY = (flags & 0x20)? readFloat() : 0.0;
			setValue(e, "mixX", mixX, 1.0);
			setValue(e, "mixY", mixY, mixX);
			setValue(e, "mixScaleX", mixScaleX, 1.0);
			setValue(e, "mixScaleY", mixScaleY, mixScaleX);
			setValue(e, "mixShearY", (flags & 0x40)? readFloat() : 0.0, 1.0);
			return;
		}
	}
	function read_path_chank () {
		const n = readVarint(true);
		const elm = new Array(n);
		const path_function_list = {
			"3.4" : [fn_04, fn_05, fn_06],
			"3.5" : [fn_01, fn_04, fn_05, fn_06],
			"3.6" : [fn_01, fn_04, fn_05, fn_06],
			"3.7" : [fn_01, fn_04, fn_05, fn_06],
			"3.8" : [fn_02, fn_03, fn_04, fn_05, fn_06],
			"4.0" : [fn_02, fn_03, fn_04, fn_05, fn_path_01],
			"4.1" : [fn_02, fn_03, fn_04, fn_05, fn_path_01],
			"4.2" : [fn_02, fn_03, fn_04, fn_07, fn_path_01]
		};

		for (let i = 0; i < n; i++) {
			const name = readString();
			elm[i] = read_cell(name, path_function_list[version]);
		}
		return elm;

		function fn_01 (e) {
			setVarint(e, "order", null, true);
			return;
		}
		function fn_02 (e) {
			setVarint(e, "order", 0, true);
			return;
		}
		function fn_03 (e) {
			setBoolean(e, "skin", false);
			return;
		}
		function fn_04 (e) {
			setValue(e, "bones", getNameLengthedArray("bones"), null);
			e["target"] = getName("slots");
			return;
		}
		function fn_05 (e) {
			const positionMode = readVarint(true);
			const spacingMode = readVarint(true);
			const rotateMode = readVarint(true);
			setValue(e, "positionMode", position_table[positionMode], "percent");
			setValue(e, "spacingMode", spacing_table[spacingMode], "length");
			setValue(e, "rotateMode", rotate_table[rotateMode], "tangent");
			setFloat(e, "rotation", 0.0);
			setFloat(e, "position", 0.0, ((0x01 << positionMode) & 0x01)? size_scale : 1.0);
			setFloat(e, "spacing", 0.0, ((0x01 << spacingMode) & 0x03)? size_scale : 1.0);
			return;
		}
		function fn_06 (e) {
			setFloat(e, "rotateMix", 1.0);
			setFloat(e, "translateMix", 1.0);
			return;
		}
		function fn_07 (e) {
			const flags = readByte();
			const positionMode = flags & 0x01;
			const spacingMode = (flags >> 1) & 0x03;
			const rotateMode = (flags >> 3) & 0x03;
			setValue(e, "positionMode", position_table[positionMode], "percent");
			setValue(e, "spacingMode", spacing_table[spacingMode], "length");
			setValue(e, "rotateMode", rotate_table[rotateMode], "tangent");
			setValue(e, "rotation", (flags & 0x80)? readFloat() : 0.0, 0.0);
			setFloat(e, "position", 0.0, ((0x01 << positionMode) & 0x01)? size_scale : 1.0);
			setFloat(e, "spacing", 0.0, ((0x01 << spacingMode) & 0x03)? size_scale : 1.0);
			return;
		}
	}
	function read_physics_chank () {
		const n = readVarint(true);
		const elm = new Array(n);

		for (let i = 0; i < n; i++) {
			const name = readString();
			elm[i] = read_cell(name, [fn_01]);
		}
		return elm;

		function fn_01 (e) {
			setVarint(e, "order", 0, true);
			e["bone"] = getName("bones");

			let flags = readByte();
			setValue(e, "skin", (flags & 0x01) == 0x01, false);
			setValue(e, "x", (flags & 0x02)? readFloat() : 0.0, 0.0);
			setValue(e, "y", (flags & 0x04)? readFloat() : 0.0, 0.0);
			setValue(e, "rotate", (flags & 0x08)? readFloat() : 0.0, 0.0);
			setValue(e, "scaleX", (flags & 0x10)? readFloat() : 0.0, 0.0);
			setValue(e, "shearX", (flags & 0x20)? readFloat() : 0.0, 0.0);
			setValue(e, "limit", size_scale * ((flags & 0x40)? readFloat() : 5e3), 5e3);
			setValue(e, "fps", readByte() & 0xff, 60);
			setFloat(e, "inertia", 1.0);
			setFloat(e, "strength", 100.0);
			setFloat(e, "damping", 1.0);
			const mass = (flags & 0x80)? readFloat() : 1;
			setValue(e, "mass", 1.0 / mass, 1);
			setFloat(e, "wind", 0.0);
			setFloat(e, "gravity", 0.0);

			fn_physics_01 (e);
			return;
		}
	}
	function read_constraints_chank () {
		const n = readVarint(true);
		const elm = new Array(n);
		const constraints_function_list = {
			"4.3" : [fn_ik, fn_path, fn_transform, fn_physics, fn_slider]
		};
		const ScaleY_table = ["none", "uniform", "volume"];
		const tr_tbl = [["rotate", 1],["x", size_scale],["y", size_scale],["scaleX", 1],["scaleY", 1],["shearY", 1]];

		for (let i = 0; i < n; i++) {
			const name = readString();
			const type = readByte();
			elm[i] = constraints_function_list[version][type](name);
		}
		return elm;

		function fn_ik (name) {
			const e = new Object();
			e["type"] = "ik";
			e["name"] = name;
			setValue(e, "bones", getNameLengthedArray("bones"), null);
			e["target"] = getName("bones");
			const flags = readByte();
			setValue(e, "skin", (flags & 0x01) == 0x01, false);
			setValue(e, "scaleY", (flags & 0x02)? ScaleY_table[readByte()] : "none", "none");
			setValue(e, "bendPositive", (flags & 0x04) != 0x04, true);
			setValue(e, "compress", (flags & 0x08) == 0x08, false);
			setValue(e, "stretch", (flags & 0x10) == 0x10, false);
			let mix = 0.0;
			if (flags & 0x20) {
				if (flags & 0x40)
					mix = readFloat();
				else
					mix = 1.0;
			}
			setValue(e, "mix", mix, 1.0);
			setValue(e, "softness", ((flags & 0x80) == 0x80)? size_scale * readFloat() : 0.0, 0.0);
			return e;
		}
		function fn_transform (name) {
			const e = new Object();
			e["type"] = "transform";
			e["name"] = name;
			setValue(e, "bones", getNameLengthedArray("bones"), null);
			e["source"] = getName("bones");
			let flags = readByte();
			setValue(e, "skin", (flags & 0x01) == 0x01, false);
			setValue(e, "localSource", (flags & 0x02) == 0x02, false);
			setValue(e, "localTarget", (flags & 0x04) == 0x04, false);
			setValue(e, "additive", (flags & 0x08) == 0x08, false);
			setValue(e, "clamp", (flags & 0x10) == 0x10, false);
			const n = flags >> 5;
			const tmp = new Object();
			for (let i = 0; i < n; i++) {
				const key1 = readByte();
				if (key1 >= tr_tbl.length)
					continue;
				const s1 = tr_tbl[key1][0];
				if (!Object.hasOwn(tmp, s1))
					tmp[s1] = new Object();
				setFloat(tmp[s1], "offset", 0.0, tr_tbl[key1][1]);
				const m = readByte();
				if (m && !Object.hasOwn(tmp[s1], "to"))
					tmp[s1]["to"] = new Object();
				for (let j = 0; j < m; j++) {
					const key2 = readByte();
					if (key2 >= tr_tbl.length)
						continue;
					const s2 = tr_tbl[key2][0];
					if (!Object.hasOwn(tmp[s1]["to"], s2))
						tmp[s1]["to"][s2] = new Object();
					setFloat(tmp[s1]["to"][s2], "offset", 0.0, tr_tbl[key2][1]);
					setFloat(tmp[s1]["to"][s2], "max", 1.0, tr_tbl[key2][1]);
					setFloat(tmp[s1]["to"][s2], "scale", 1.0, tr_tbl[key2][1] / tr_tbl[key1][1]);
				}
			}
			setValue(e, "properties", tmp, null);

			flags = readByte();
			setValue(e, "rotation", (flags & 0x01)? readFloat() : 0.0, 0.0);
			setValue(e, "x", (flags & 0x02)? size_scale * readFloat() : 0.0, 0.0);
			setValue(e, "y", (flags & 0x04)? size_scale * readFloat() : 0.0, 0.0);
			setValue(e, "scaleX", (flags & 0x08)? readFloat() : 0.0, 0.0);
			setValue(e, "scaleY", (flags & 0x10)? readFloat() : 0.0, 0.0);
			setValue(e, "shearY", (flags & 0x20)? readFloat() : 0.0, 0.0);

			flags = readByte();
			const mixRotate = (flags & 0x01)? readFloat() : 0.0;
			const mixX = (flags & 0x02)? readFloat() : 0.0;
			const mixY = (flags & 0x04)? readFloat() : 0.0;
			const mixScaleX = (flags & 0x08)? readFloat() : 0.0;
			const mixScaleY = (flags & 0x10)? readFloat() : 0.0;
			const mixShearY = (flags & 0x20)? readFloat() : 0.0;
			setValue(e, "mixRotate", mixRotate, (Object.hasOwn(tmp, "rotate"))? 1.0 : mixRotate);

			setValue(e, "mixX", mixX, (Object.hasOwn(tmp, "x"))? 1.0 : mixX);
			let v = (Object.hasOwn(tmp, "x"))? mixX : 0.0;
			setValue(e, "mixY", mixY, (Object.hasOwn(tmp, "y"))? v : mixY);

			setValue(e, "mixScaleX", mixScaleX, (Object.hasOwn(tmp, "scaleX"))? 1.0 : mixScaleX);
			v = (Object.hasOwn(tmp, "scaleX"))? mixScaleX : 0.0;
			setValue(e, "mixScaleY", mixScaleY, (Object.hasOwn(tmp, "scaleY"))? v : mixScaleY);

			setValue(e, "mixShearY", mixShearY, (Object.hasOwn(tmp, "shearY"))? 1.0 : mixShearY);
			return e;
		}
		function fn_path (name) {
			const e = new Object();
			e["type"] = "path";
			e["name"] = name;

			setValue(e, "bones", getNameLengthedArray("bones"), null);
			e["slot"] = getName("slots");

			const flags = readByte();
			setValue(e, "skin", (flags & 0x01) == 0x01, false);
			const positionMode = (flags >> 1) & 0x01;
			const spacingMode = (flags >> 2) & 0x03;
			const rotateMode = (flags >> 4) & 0x03;
			setValue(e, "positionMode", position_table[positionMode], "percent");
			setValue(e, "spacingMode", spacing_table[spacingMode], "length");
			setValue(e, "rotateMode", rotate_table[rotateMode], "tangent");
			setValue(e, "rotation", (flags & 0x80)? readFloat() : 0.0, 0.0);
			setFloat(e, "position", 0.0, ((0x01 << positionMode) & 0x01)? size_scale : 1.0);
			setFloat(e, "spacing", 0.0, ((0x01 << spacingMode) & 0x03)? size_scale : 1.0);

			fn_path_01(e);
			return e;
		}
		function fn_physics (name) {
			const e = new Object();
			e["type"] = "physics";
			e["name"] = name;

			e["bone"] = getName("bones");
			let flags = readByte();
			setValue(e, "skin", (flags & 0x01) == 0x01, false);
			setValue(e, "x", (flags & 0x02)? readFloat() : 0.0, 0.0);
			setValue(e, "y", (flags & 0x04)? readFloat() : 0.0, 0.0);
			setValue(e, "rotate", (flags & 0x08)? readFloat() : 0.0, 0.0);

			let scaleX = (flags & 0x10)? readFloat() : 0.0;
			let ScaleYMode = "none";
			if (scaleX < -2) {
				ScaleYMode = "volume";
				scaleX = -2 - scaleX;
			} else if (scaleX < 0) {
				ScaleYMode = "uniform";
				scaleX = -1 - scaleX;
			}
			setValue(e, "scaleX", scaleX, 0.0);
			setValue(e, "scaleY", ScaleYMode, "none");

			setValue(e, "shearX", (flags & 0x20)? readFloat() : 0.0, 0.0);
			setValue(e, "limit", size_scale * ((flags & 0x40)? readFloat() : 5e3), 5e3);
			setValue(e, "fps", readByte() & 0xff, 60);
			setFloat(e, "inertia", 0.5);
			setFloat(e, "strength", 100.0);
			setFloat(e, "damping", 0.85);
			const mass = (flags & 0x80)? readFloat() : 1;
			setValue(e, "mass", 1.0 / mass, 1);
			setFloat(e, "wind", 0.0);
			setFloat(e, "gravity", 0.0);

			fn_physics_01(e);
			return e;
		}
		function fn_slider (name) {
			const e = new Object();
			e["type"] = "slider";
			e["name"] = name;
			let flags = readByte();
			setValue(e, "skin", (flags & 0x01) == 0x01, false);
			setValue(e, "loop", (flags & 0x02) == 0x02, false);
			setValue(e, "additive", (flags & 0x04) == 0x04, false);

			if (nonessential && (flags & 0x40))
				setValue(e, "max", (flags & 0x08)? readFloat() : 0.0, 0.0);
			else
				setValue(e, "time", ((flags & 0x08)? readFloat() : 0.0) * time_scale, 0.0);
			if (!Object.hasOwn(e, "max") && (flags & 0x40))
				setValue(e, "max", 0.0, 0.0);

			let mix = 0;
			if (flags & 0x10) {
				if (flags & 0x20)
					mix = readFloat();
				else
					mix = 1;
			}
			setValue(e, "mix", mix, 1.0);

			if (flags & 0x40) {
				setValue(e, "local", (flags & 0x80) == 0x80, false);
				e["bone"] = getName("bones");

				const offset = readFloat();
				const property = tr_tbl[readByte()];
				const propertyScale = property[1];

				e["property"] = property[0];
				setValue(e, "from", offset * propertyScale, 0.0);
				setFloat(e, "to", 0.0);
				setFloat(e, "scale", 1.0, 1.0 / propertyScale);
			}
			return e;
		}
	}

	function fn_physics_01 (e) {
		const flags = readByte();
		setValue(e, "inertiaGlobal", (flags & 0x01) == 0x01, false);
		setValue(e, "strengthGlobal", (flags & 0x02) == 0x02, false);
		setValue(e, "dampingGlobal", (flags & 0x04) == 0x04, false);
		setValue(e, "massGlobal", (flags & 0x08) == 0x08, false);
		setValue(e, "windGlobal", (flags & 0x10) == 0x10, false);
		setValue(e, "gravityGlobal", (flags & 0x20) == 0x20, false);
		setValue(e, "mixGlobal", (flags & 0x40) == 0x40, false);
		setValue(e, "mix", (flags & 0x80)? readFloat() : 1, 1);
		return;
	}
	function fn_path_01 (e) {
		setFloat(e, "mixRotate", 1.0);
		const mixX = readFloat();
		const mixY = readFloat();
		setValue(e, "mixX", mixX, 1.0);
		setValue(e, "mixY", mixY, mixX);
		return;
	}
})();

//skin
(function () {
	const fp_tbl = {
		"3.1" : [RdSkin_1, RdAtt1, exporter_1],
		"3.4" : [RdSkin_1, RdAtt2, exporter_1],
		"3.5" : [RdSkin_1, RdAtt2, exporter_1],
		"3.6" : [RdSkin_1, RdAtt2, exporter_1],
		"3.7" : [RdSkin_1, RdAtt2, exporter_1],
		"3.8" : [RdSkin_2, RdAtt2, exporter_2],
		"4.0" : [RdSkin_2, RdAtt2, exporter_2],
		"4.1" : [RdSkin_2, RdAtt2, exporter_2],
		"4.2" : [RdSkin_3, RdAtt3, exporter_3],
		"4.3" : [RdSkin_4, RdAtt3, exporter_3]
	};
	const skin_arr = read_skin_chank();
	json["skins"] = fp_tbl[version][2](skin_arr);

	function read_skin_chank () {
		const arr = new Array(0);
		arr.push(readSkin(true));
		const n = readVarint(true);
		for (let i = 0; i < n; i++)
			arr.push(readSkin(false));
		json_name_table["skins"] = new Array(arr.length);
		for (let i = 0; i < arr.length; i++)
			json_name_table["skins"][i] = arr[i]["name"];
		return arr;
	}


	function readSkin (isDefault)
	{
		const elm = new Object();
		if (isDefault) {
			elm["name"] = "default";
		} else {
			fp_tbl[version][0](elm);
		}

		const n = readVarint(true);
		const tmp = new Object();
		for (let i = 0; i < n; i++) {
			const slotName = getName("slots");
			if (!Object.hasOwn(tmp, slotName))
				tmp[slotName] = new Object();
			const m = readVarint(true);
			for (let j = 0; j < m; j++) {
				const entryName = get_string();
				tmp[slotName][entryName] = fp_tbl[version][1](entryName);
			}
		}
		elm["attachments"] = tmp;
		return elm;
	}
	function RdSkin_1 (e) {
		e["name"] = readString();
		return;
	}
	function RdSkin_2 (e) {
		e["name"] = readStringRef();
		const name_list = ["bones", "ik", "transform", "path"];
		for (let i = 0; i < name_list.length; i++) {
			let m = readVarint(true);
			const tmp = new Array(m);
			for (let j = 0; j < m; j++)
				tmp[j] = getName(name_list[i]);
			e[name_list[i]] = tmp;
		}
		return;
	}
	function RdSkin_3 (e) {
		e["name"] = readString();
		if (nonessential)
			setColor(e, "color", "fe9e4fff");
		const name_list = ["bones", "ik", "transform", "path", "physics"];
		for (let i = 0; i < name_list.length; i++) {
			let m = readVarint(true);
			const tmp = new Array(m);
			for (let j = 0; j < m; j++)
				tmp[j] = getName(name_list[i]);
			e[name_list[i]] = tmp;
		}
		return;
	}
	function RdSkin_4 (e) {
		e["name"] = readString();
		if (nonessential)
			setColor(e, "color", "fe9e4fff");
		const constraints = new Object();
		constraints["bones"] = new Array(0);
		constraints["ik"] = new Array(0);
		constraints["transform"] = new Array(0);
		constraints["path"] = new Array(0);
		constraints["physics"] = new Array(0);
		constraints["slider"] = new Array(0);
		let m = readVarint(true);
		for (let i = 0; i < m; i++)
			constraints["bones"].push(getName("bones"));
		m = readVarint(true);
		for (let i = 0; i < m; i++) {
			const tmp = json["constraints"][readVarint(true)];
			constraints[tmp["type"]].push(tmp["name"]);
		}
		Object.keys(constraints).forEach(name => {
			if (constraints[name].length)
				e[name] = constraints[name];
		});
		return;
	}

	function RdAtt1 (entryName) {
		const type_tbl = ["region", "boundingbox", "mesh", "weightedmesh", "linkedmesh", "weightedlinkedmesh"];
		const fp_tbl = [region, boundingbox, mesh, weightedmesh, linkedmesh, linkedmesh];

		const name = readString();
		const realname = (name == null)? entryName : name;
		const type = readByte();

		const elm = new Object();
		setValue(elm, "name", realname, entryName);
		setValue(elm, "type", type_tbl[type], "region");
		fp_tbl[type](elm, realname);
		return elm;

		function region (e, name) {
			const path = readString();
			if (path !== null && path !== name)
				e["path"] = path;
			setFloat(e, "x", 0.0, size_scale);
			setFloat(e, "y", 0.0, size_scale);
			setFloat(e, "scaleX", 1.0);
			setFloat(e, "scaleY", 1.0);
			setFloat(e, "rotation", 0.0);
			e["width"] = size_scale * readFloat();
			e["height"] = size_scale * readFloat();
			setColor(e, "color", "ffffffff");
			return;
		}
		function boundingbox (e, name) {
			vertexCount = readVarint(true);
			e["vertices"] = readFloatArray(vertexCount << 1, size_scale);
			return;
		}
		function mesh (e, name) {
			const path = readString();
			if (path !== null && path !== name)
				e["path"] = path;
			setColor(e, "color", "ffffffff");
			const vertexCount = readVarint(true);
			e["uvs"] = readFloatArray(vertexCount << 1);
			e["triangles"] = readShortLengthedArray();
			e["vertices"] = readFloatArray(vertexCount << 1);
			setVarint(e, "hull", 0, true);
			if (nonessential) {
				const edges_len = readVarint(true);
				if (edges_len)
					e["edges"] = readShortArray(edges_len);
				setFloat(e, "width", 0.0, size_scale);
				setFloat(e, "height", 0.0, size_scale);
			}
			return;
		}
		function weightedmesh (e, name) {
			const path = readString();
			if (path !== null && path !== name)
				e["path"] = path;
			setColor(e, "color", "ffffffff");
			const vertexCount = readVarint(true);
			e["uvs"] = readFloatArray(vertexCount << 1);
			e["triangles"] = readShortLengthedArray();
			const vertices = new Array(0);
			for (let i = 0; i < vertexCount; i++) {
				const boneCount = Math.round(readFloat());
				vertices.push(boneCount);
				for (let j = 0; j < boneCount; j++) {
					vertices.push(Math.round(readFloat()));
					vertices.push(readFloat() * size_scale);
					vertices.push(readFloat() * size_scale);
					vertices.push(readFloat());
				}
			}
			e["vertices"] = vertices;
			setVarint(e, "hull", 0, true);
			if (nonessential) {
				const edges_len = readVarint(true);
				if (edges_len)
					e["edges"] = readShortArray(edges_len);
				setFloat(e, "width", 0.0, size_scale);
				setFloat(e, "height", 0.0, size_scale);
			}
			return;
		}
		function linkedmesh (e, name) {
			const path = readString();
			if (path !== null && path !== name)
				e["path"] = path;
			setColor(e, "color", "ffffffff");
			setValue(e, "skin", readString(), null);
			setValue(e, "parent", readString(), null);
			setBoolean(e, "ffd", true);
			if (nonessential) {
				setFloat(e, "width", 0.0, size_scale);
				setFloat(e, "height", 0.0, size_scale);
			}
			return;
		}
	}
	function RdAtt2 (entryName) {
		const type_tbl = ["region", "boundingbox", "mesh", "linkedmesh", "path", "point", "clipping"];
		const fp_tbl = [region, boundingbox, mesh, linkedmesh, path, point, clipping];
		const sub_fp = {
			"3.4" : [readString   , nop],
			"3.5" : [readString   , nop],
			"3.6" : [readString   , nop],
			"3.7" : [readString   , nop],
			"3.8" : [readStringRef, nop],
			"4.0" : [readStringRef, nop],
			"4.1" : [readStringRef, RdSequence]
		}

		const name = sub_fp[version][0]();
		const realname = (name == null)? entryName : name;
		const type = readByte();

		const elm = new Object();
		setValue(elm, "name", realname, entryName);
		setValue(elm, "type", type_tbl[type], "region");
		fp_tbl[type](elm, realname, sub_fp[version]);
		return elm;

		function region (e, name, fp) {
			const path = fp[0]();
			if (path !== null && path !== name)
				e["path"] = path;
			setFloat(e, "rotation", 0.0);
			setFloat(e, "x", 0.0, size_scale);
			setFloat(e, "y", 0.0, size_scale);
			setFloat(e, "scaleX", 1.0);
			setFloat(e, "scaleY", 1.0);
			e["width"] = size_scale * readFloat();
			e["height"] = size_scale * readFloat();
			setColor(e, "color", "ffffffff");
			fp[1](e);
			return;
		}
		function boundingbox (e, name, fp) {
			e["vertexCount"] = readVarint(true);
			e["vertices"] = readVertices(e["vertexCount"]);
			setValue(elm, "color", (nonessential)? readColor() : "ffffffff", "ffffffff");
			return;
		}
		function mesh (e, name, fp) {
			const path = fp[0]();
			if (path !== null && path !== name)
				e["path"] = path;
			setColor(e, "color", "ffffffff");
			const vertexCount = readVarint(true);
			e["uvs"] = readFloatArray(vertexCount << 1);
			e["triangles"] = readShortLengthedArray();
			e["vertices"] = readVertices(vertexCount);
			setVarint(e, "hull", 0, true);
			fp[1](e);
			if (nonessential) {
				const edges_len = readVarint(true);
				if (edges_len)
					e["edges"] = readShortArray(edges_len);
				setFloat(e, "width", 0.0, size_scale);
				setFloat(e, "height", 0.0, size_scale);
			}
			return;
		}
		function linkedmesh (e, name, fp) {
			const path = fp[0]();
			if (path !== null && path !== name)
				e["path"] = path;
			setColor(e, "color", "ffffffff");
			setValue(elm, "skin", fp[0](), null);
			setValue(elm, "parent", fp[0](), null);
			setBoolean(e, "timelines", true);
			fp[1](e);
			if (nonessential) {
				setFloat(e, "width", 0.0, size_scale);
				setFloat(e, "height", 0.0, size_scale);
			}
			return;
		}

		function path (e, name, fp) {
			setBoolean(e, "closed", false);
			setBoolean(e, "constantSpeed", true);
			e["vertexCount"] = readVarint(true);
			e["vertices"] = readVertices(e["vertexCount"]);
			e["lengths"] = readFloatArray(e["vertexCount"] / 3, size_scale);
			setValue(e, "color", (nonessential)? readColor() : "ffffffff", "ffffffff");
			return;
		}

		function point (e, name, fp) {
			setFloat(e, "rotation", 0.0);
			setFloat(e, "x", 0.0, size_scale);
			setFloat(e, "y", 0.0, size_scale);
			setValue(e, "color", (nonessential)? readColor() : "60f000ff", "60f000ff");
			return;
		}

		function clipping (e, name, fp) {
			e["end"] = getName("slots");
			e["vertexCount"] = readVarint(true);
			e["vertices"] = readVertices(e["vertexCount"]);
			setValue(e, "color", (nonessential)? readColor() : "3a3aceff", "3a3aceff");
			return;
		}
		function RdSequence (e) {
			if (readBoolean())
				setSequence(e);
		}
		function readVertices(vertexCount) {
			const verticesLength = vertexCount << 1;

			if (!readBoolean()) {
				return readFloatArray(verticesLength, size_scale);
			}
			const vertices = new Array(0);
			for (let i = 0; i < vertexCount; i++) {
				const boneCount = readVarint(true);
				vertices.push(boneCount);
				for (let j = 0; j < boneCount; j++) {
					vertices.push(readVarint(true));
					vertices.push(readFloat() * size_scale);
					vertices.push(readFloat() * size_scale);
					vertices.push(readFloat());
				}
			}
			return vertices;
		}
	}
	function RdAtt3 (entryName) {
		const type_tbl = ["region", "boundingbox", "mesh", "linkedmesh", "path", "point", "clipping"];
		const fp_tbl = [region, boundingbox, mesh, linkedmesh, path, point, clipping];
		const sub_fp = {
			"4.2" : [readVertices_2, nop, lm2, nop],
			"4.3" : [readVertices_3, me3, lm3, cl3]
		};

		const type = readByte();
		const name = (type & 0x08)? readStringRef() : entryName;
		const realname = (name === null)? entryName : name;

		const elm = new Object();
		setValue(elm, "name", realname, entryName);
		setValue(elm, "type", type_tbl[type & 0x07], "region");
		fp_tbl[type & 0x07](elm, realname, type, sub_fp[version]);
		return elm;

		function region (e, name, flags, fp) {
			const path = (flags & 0x10)? readStringRef() : null;
			if (path !== null && path !== name)
				e["path"] = path;
			if (flags & 0x20)
				setColor(e, "color", "ffffffff");
			if (flags & 0x40)
				setSequence(e);
			if (flags & 0x80)
				setFloat(e, "rotation", 0.0);
			setFloat(e, "x", 0.0, size_scale);
			setFloat(e, "y", 0.0, size_scale);
			setFloat(e, "scaleX", 1.0);
			setFloat(e, "scaleY", 1.0);
			e["width"] = size_scale * readFloat();
			e["height"] = size_scale * readFloat();
			return;
		}
		function boundingbox (e, name, flags, fp) {
			e["vertexCount"] = readVarint(true);
			e["vertices"] = fp[0](e["vertexCount"], flags & 0x10);
			setValue(e, "color", (nonessential)? readColor() : "ffffffff", "ffffffff");
			return;
		}

		function mesh (e, name, flags, fp) {
			const path = (flags & 0x10)? readStringRef() : null;
			if (path !== null && path !== name)
				e["path"] = path;
			if (flags & 0x20)
				setColor(e, "color", "ffffffff");
			if (flags & 0x40)
				setSequence(e);
			const hullLength = readVarint(true);
			if (hullLength)
				e["hull"] = hullLength;
			const vertexCount = readVarint(true);
			e["vertices"] = fp[0](vertexCount, flags & 0x80);
			e["uvs"] = readFloatArray(2 * vertexCount);
			e["triangles"] = readVarintArray(3 * (2 * vertexCount - hullLength - 2));
			fp[1](e);

			if (nonessential) {
				const edges_len = readVarint(true);
				if (edges_len)
					e["edges"] = readVarintArray(edges_len);
				setFloat(e, "width", 0.0, size_scale);
				setFloat(e, "height", 0.0, size_scale);
			}
			return;
		}
		function me3 (e) {
			const slotNames = new Array(readVarint(true));
			for (let i = 0; i < slotNames.length; i++)
				slotNames[i] = getName("slots");
			if (slotNames.length)
				e["timelineSlots"] = slotNames;
			return;
		}

		function linkedmesh (e, name, flags, fp) {
			const path = (flags & 0x10)? readStringRef() : null;
			if (path !== null && path !== name)
				e["path"] = path;
			if (flags & 0x20)
				setColor(e, "color", "ffffffff");
			if (flags & 0x40)
				setSequence(e);
			setValue(e, "timelines", (flags & 0x80) != 0, true);
			fp[2](e);
			if (nonessential) {
				setFloat(e, "width", 0.0, size_scale);
				setFloat(e, "height", 0.0, size_scale);
			}
			return;
		}
		function lm2 (e) {
			e["skin"] = readVarint(true);
			e["parent"] = readStringRef();
			return;
		}
		function lm3 (e) {
			e["slot"] = getName("slots");
			e["skin"] = readVarint(true);
			e["source"] = readStringRef();
			return;
		}
		function path (e, name, flags, fp) {
			setValue(e, "closed", (flags & 0x10) != 0, false);
			setValue(e, "constantSpeed", (flags & 0x20) != 0, true);
			e["vertexCount"] = readVarint(true);
			e["vertices"] = fp[0](e["vertexCount"], flags & 0x40);
			e["lengths"] = readFloatArray(e["vertexCount"] / 3, size_scale);
			setValue(e, "color", (nonessential)? readColor() : "ffffffff", "ffffffff");
			return;
		}
		function point (e, name, flags, fp) {
			setFloat(e, "rotation", 0.0);
			setFloat(e, "x", 0.0, size_scale);
			setFloat(e, "y", 0.0, size_scale);
			setValue(e, "color", (nonessential)? readColor() : "60f000ff", "60f000ff");
			return;
		}

		function clipping (e, name, flags, fp) {
			e["end"] = getName("slots");
			e["vertexCount"] = readVarint(true);
			e["vertices"] = fp[0](e["vertexCount"], flags & 0x10);
			fp[3](e, flags);
			setValue(e, "color", (nonessential)? readColor() : "3a3aceff", "3a3aceff");
			return;
		}
		function cl3 (e, flags) {
			setValue(e, "convex", (flags & 0x20) != 0, false);
			setValue(e, "inverse", (flags & 0x40) != 0, false);
			return;
		}
		function readVertices_2 (vertexCount, flag) {
			if (!flag)
				return readFloatArray(2 * vertexCount, size_scale);
			const vertices = new Array(0);
			for (let i = 0; i < vertexCount; i++) {
				const boneCount = readVarint(true);
				vertices.push(boneCount);
				for (let j = 0; j < boneCount; j++) {
					vertices.push(readVarint(true));
					vertices.push(readFloat() * size_scale);
					vertices.push(readFloat() * size_scale);
					vertices.push(readFloat());
				}
			}
			return vertices;
		}
		function readVertices_3 (vertexCount, flag) {
			if (!flag)
				return readFloatArray(2 * vertexCount, size_scale);
			const n = readVarint(true);
			const vertices = new Array(0);
			for (let i = 0; i < n;) {
				const m = readVarint(true); i++;
				vertices.push(m);
				for (let j = 0; j < m; j++) {
					vertices.push(readVarint(true)); i++;
					vertices.push(readFloat() * size_scale);
					vertices.push(readFloat() * size_scale);
					vertices.push(readFloat());
				}
			}
			return vertices;
		}
	}
	function setSequence (e) {
		const tmp = new Object();
		setVarint(tmp, "count", 0, true);
		setVarint(tmp, "start", 1, true);
		setVarint(tmp, "digits", 0, true);
		setVarint(tmp, "setup", 0, true);
		e["sequence"] = tmp;
		return;
	}


	function exporter_1 (arr) {
		const elm = new Object();
		for (let i = 0; i < arr.length; i++)
			elm[arr[i]["name"]] = arr[i]["attachments"];
		return elm;
	}
	function exporter_2 (arr) {
		return arr;
	}
	function exporter_3 (arr) {
		for (let i = 0; i < arr.length; i++) {
			if (Object.hasOwn(arr[i]["attachments"], "skin")) {
				const num = arr[i]["attachments"]["skin"];
				const name = arr[num]["name"];
				arr[i]["attachments"]["skin"] = name;
			}
		}
		return arr;
	}
})();

//event
(function () {
	const rdS = {
		"3.1" : readString, "3.4" : readString, "3.5" : readString,
		"3.6" : readString, "3.7" : readString,
		"3.8" : readStringRef, "4.0" : readStringRef, "4.1" : readStringRef,
		"4.2" : readString, "4.3" : readString
	}
	const fp_tbl = {
		"3.1" : type_1, "3.4" : type_1, "3.5" : type_1, "3.6" : type_1,
		"3.7" : type_2, "3.8" : type_2, "4.0" : type_2, "4.1" : type_2, "4.2" : type_2, "4.3" : type_2
	};

	const n = readVarint(true);
	const elm = new Object();
	json_name_table["events"] = new Array(n);
	for (let i = 0; i < n; i++) {
		const name = rdS[version]();
		json_name_table["events"][i] = name;
		elm[name] = fp_tbl[version]();
	}
	json["events"] = elm;
	return;

	function type_1 () {
		const tmp = new Object();
		setVarint(tmp, "int", 0, false);
		setFloat(tmp, "float", 0);
		const str = readString();
		setValue(tmp, "string", (str == null)? "" : str, "");
		return tmp;
	}
	function type_2 () {
		const tmp = type_1();
		const audio = readString();
		setValue(tmp, "audio", audio, null);
		if (audio != null) {
			setFloat(tmp, "volume", 1.0);
			setFloat(tmp, "balance", 0.0);
		}
		return tmp;
	}
})();

//animations
(function () {
	const fp_tbl = {
		"3.1" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_att, tl_DO, tl_EV],
		"3.4" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_att, tl_DO, tl_EV],
		"3.5" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_att, tl_DO, tl_EV],
		"3.6" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_att, tl_DO, tl_EV],
		"3.7" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_att, tl_DO, tl_EV],
		"3.8" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_att, tl_DO, tl_EV],
		"4.0" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_att, tl_DO, tl_EV],
		"4.1" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_att, tl_DO, tl_EV],
		"4.2" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_phy, tl_att, tl_DO, tl_EV],
		"4.3" : [tl_SLT, tl_BN, tl_ik, tl_TF, tl_path, tl_phy, tl_sld, tl_att, tl_DO, tl_DOF, tl_EV]
	};
	const fp_pop = {
		"3.1" : nop, "3.4" : nop, "3.5" : nop, "3.6" : nop, "3.7" : nop, "3.8" : nop,
		"4.0" : readVarint, "4.1" : readVarint, "4.2" : readVarint, "4.3" : readVarint
	};
	const fp_anim_color = {
		"3.1" : nop, "3.4" : nop, "3.5" : nop, "3.6" : nop, "3.7" : nop, "3.8" : nop,
		"4.0" : nop, "4.1" : nop, "4.2" : nop, "4.3" : setColor
	};
	const skip_bezier_count = fp_pop[version];

	const animations = new Object();
	const n = readVarint(true);
	json_name_table["animations"] = new Array(n);
	for (let i = 0; i < n; i++) {
		const name = readString();
		json_name_table["animations"][i] = name;
		const anim = new Object();
		skip_bezier_count(true);
		for (let j = 0; j < fp_tbl[version].length; j++) {
			const m = readVarint(true);
			if (m) {
				const tmp = fp_tbl[version][j](m);
				anim[tmp[0]] = tmp[1];
			}
		}
		if (nonessential)
			fp_anim_color[version](anim, "color", null);
		animations[name] = anim;
	}
	json["animations"] = animations;
	return;

	function tl_SLT (n) {
		const ColorTimeline = (function () {
			return [r1, r2];

			function r1 (frameCount, name1, n) {
				skip_bezier_count(true);
				const e = new Array(frameCount);
				for (let i = 0; i < frameCount; i++) {
					e[i] = new Object();
					setTime(e[i]);
					e[i][name1] = readHex(n);
					ifSetCurve(e, i, frameCount, n);
				}
				return e;
			}
			function r2 (frameCount, name1, n, name2, m) {
				skip_bezier_count(true);
				const e = new Array(frameCount);
				for (let i = 0; i < frameCount; i++) {
					e[i] = new Object();
					setTime(e[i]);
					e[i][name1] = readHex(n);
					e[i][name2] = readHex(m);
					ifSetCurve(e, i, frameCount, n + m);
				}
				return e;
			}
		})();

		const fp_tbl = [
			[slots_attachment, slots_color, slots_twoColor],
			[slots_attachment, slots_rgba, slots_rgb, slots_rgba2, slots_rgb2, slots_alpha],
			[slots_attachment2, slots_rgba, slots_rgb, slots_rgba2, slots_rgb2, slots_alpha]
		];
		const tbl = {
			"3.1" : fp1, "3.4" : fp2, "3.5" : fp2, "3.6" : fp3, "3.7" : fp3, "3.8" : fp3,
			"4.0" : fp4, "4.1" : fp5, "4.2" : fp5, "4.3" : fp5
		}

		const fp = tbl[version];
		const elm = new Object();
		for (let i = 0; i < n; i++) {
			const name = getName("slots");
			elm[name] = new Object();
			const m = readVarint(true);
			for (let j = 0; j < m; j++) {
				const type = readByte();
				const frameCount = readVarint(true);
				const tmp = fp(type, frameCount);
				elm[name][tmp[0]] = tmp[1];
			}
		}
		return ["slots", elm];

		function fp1 (type, frameCount) {
			if (type != 3 && type != 4) {
				console.error("error at animation slots");
				process.exit(1);
			}
			return fp_tbl[0][(type + 1) & 0x01](frameCount);
		}

		function fp2 (type, frameCount) {
			if (type >= 2) {
				console.error("error at animation slots");
				process.exit(1);
			}
			return fp_tbl[0][type](frameCount);
		}

		function fp3 (type, frameCount) {
			if (type >= 3) {
				console.error("error at animation slots");
				process.exit(1);
			}
			return fp_tbl[0][type](frameCount);
		}

		function fp4 (type, frameCount) {
			if (type >= 6) {
				console.error("error at animation slots");
				process.exit(1);
			}
			return fp_tbl[1][type](frameCount);
		}

		function fp5 (type, frameCount) {
			if (type >= 6) {
				console.error("error at animation slots");
				process.exit(1);
			}
			return fp_tbl[2][type](frameCount);
		}

		function slots_attachment (frameCount) {
			const tmp = new Array(frameCount);
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				tmp[i]["name"] = get_string();
			}
			return ["attachment", tmp];
		}

		function slots_attachment2 (frameCount) {
			const tmp = new Array(frameCount);
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				setValue(tmp[i], "name", get_string(), null);
			}
			return ["attachment", tmp];
		}

		function slots_color (frameCount) {
			return ["color", ColorTimeline[0](frameCount, "color", 4)];
		}

		function slots_twoColor (frameCount) {
			const t = ColorTimeline[1](frameCount, "light", 4, "dark", 4);
			for (let i = 0; i < frameCount; i++)
				t[i]["dark"] = t[i]["dark"].slice(2);
			return ["twoColor", t];
		}

		function slots_rgba (frameCount) {
			return ["rgba", ColorTimeline[0](frameCount, "color", 4)];
		}

		function slots_rgb (frameCount) {
			return ["rgb", ColorTimeline[0](frameCount, "color", 3)];
		}

		function slots_rgba2 (frameCount) {
			return ["rgba2", ColorTimeline[1](frameCount, "light", 4, "dark", 3)];
		}

		function slots_rgb2 (frameCount) {
			return ["rgb2", ColorTimeline[1](frameCount, "light", 3, "dark", 3)];
		}

		function slots_alpha (frameCount) {
			return ["alpha", ColorTimeline[0](frameCount, "value", 1)];
		}
	}

	function tl_BN (n) {
		const tbl = {
			"3.1" : [fp1, null, null], "3.4" : [fp2, null, null], "3.5" : [fp2, null, null],
			"3.6" : [fp2, null, null], "3.7" : [fp2, null, null], "3.8" : [fp2, 0, 1],
			"4.0" : [fp3, 0, 1], "4.1" : [fp3, 0, 1], "4.2" : [fp4, 0, 1], "4.3" : [fp4, 0, 1]
		}
		const inherit_tbl = ["Normal", "OnlyTranslation", "NoRotationOrReflection", "NoScale", "NoScaleOrReflection"];

		const elm = new Object();
		for (let i = 0; i < n; i++) {
			const name = getName("bones");
			elm[name] = new Object();
			const m = readVarint(true);
			for (let j = 0; j < m; j++) {
				const type = readByte();
				const frameCount = readVarint(true);
				const tmp = tbl[version][0](type, frameCount);
				elm[name][tmp[0]] = tmp[1];
			}
		}
		return ["bones", elm];

		function fp1 (type, frameCount) {
			const fpl = [bn_scale, bn_rotate, bn_translate];
			if (type >= fpl.length) {
				console.error("error at animation bones");
				process.exit(1);
			}
			return fpl[type](frameCount);
		}

		function fp2 (type, frameCount) {
			const fpl = [bn_rotate, bn_translate, bn_scale, bn_shear];
			if (type >= fpl.length) {
				console.error("error at animation bones");
				process.exit(1);
			}
			return fpl[type](frameCount);
		}

		function fp3 (type, frameCount) {
			readVarint(true);
			const fpl = [
				bn_rotateV4, bn_translate, bn_translateX, bn_translateY,
				bn_scale, bn_scaleX, bn_scaleY, bn_shear, bn_shearX, bn_shearY
			];
			if (type >= fpl.length) {
				console.error("error at animation bones");
				process.exit(1);
			}
			return fpl[type](frameCount);
		}

		function fp4 (type, frameCount) {
			if (type == 10)
				return bn_inherit(frameCount);
			return fp3(type, frameCount);
		}

		function bn_rotate (frameCount) {
			return ["rotate", setTimeline1(frameCount, "angle", tbl[version][1])];
		}

		function bn_rotateV4 (frameCount) {
			return ["rotate", setTimeline1(frameCount, "value", tbl[version][1])];
		}

		function bn_translate (frameCount) {
			return ["translate", setTimeline2(frameCount, "x", "y", tbl[version][1], size_scale)];
		}

		function bn_translateX (frameCount) {
			return ["translatex", setTimeline1(frameCount, "value", 0, size_scale)];
		}

		function bn_translateY (frameCount) {
			return ["translatey", setTimeline1(frameCount, "value", 0, size_scale)];
		}

		function bn_scale (frameCount) {
			return ["scale", setTimeline2(frameCount, "x", "y", tbl[version][2])];
		}

		function bn_scaleX (frameCount) {
			return ["scalex", setTimeline1(frameCount, "value", 1)];
		}

		function bn_scaleY (frameCount) {
			return ["scaley", setTimeline1(frameCount, "value", 1)];
		}

		function bn_shear (frameCount) {
			return ["shear", setTimeline2(frameCount, "x", "y", tbl[version][1])];
		}

		function bn_shearX (frameCount) {
			return ["shearx", setTimeline1(frameCount, "value", 0)];
		}

		function bn_shearY (frameCount) {
			return ["sheary", setTimeline1(frameCount, "value", 0)];
		}

		function bn_inherit (frameCount) {
			const e = new Array(frameCount);
			for (let i = 0; i < frameCount; i++) {
				e[i] = new Object();
				setValue(e[i], "inherit", inherit_tbl[readByte()], "Normal");
			}
			return ["inherit", e];
		}
	}

	function tl_ik (n) {
		const tbl = {
			"3.1" : [fp1, "ik"], "3.4" : [fp1, "ik"], "3.5" : [fp1, "ik"], "3.6" : [fp1, "ik"],
			"3.7" : [fp2, "ik"], "3.8" : [fp3, "ik"],
			"4.0" : [fp4, "ik"], "4.1" : [fp4, "ik"], "4.2" : [fp5, "ik"], "4.3" : [fp5, "constraints"]
		}

		const elm = new Object();
		for (let i = 0; i < n; i++) {
			const name = getName(tbl[version][1]);
			const frameCount = readVarint(true);
			const arr = new Array(frameCount);
			tbl[version][0](arr, frameCount);
			elm[name] = arr;
		}
		return ["ik", elm];

		function fp1 (tmp, frameCount) {
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				setFloat(tmp[i], "mix", 1.0);
				setValue(tmp[i], "bendPositive", (readSByte() > 0), true);
				ifSetCurve(tmp, i, frameCount, 1);
			}
			return;
		}
		function fp2 (tmp, frameCount) {
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				setFloat(tmp[i], "mix", 1.0);
				setValue(tmp[i], "bendPositive", (readSByte() > 0), true);
				setBoolean(tmp[i], "compress", true);
				setBoolean(tmp[i], "stretch", false);
				ifSetCurve(tmp, i, frameCount, 1);
			}
			return;
		}
		function fp3 (tmp, frameCount) {
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				setFloat(tmp[i], "mix", 1.0);
				setFloat(tmp[i], "softness", 0.0, size_scale);
				setValue(tmp[i], "bendPositive", (readSByte() > 0), true);
				setBoolean(tmp[i], "compress", false);
				setBoolean(tmp[i], "stretch", false);
				ifSetCurve(tmp, i, frameCount, 2);
			}
			return;
		}
		function fp4 (tmp, frameCount) {
			readVarint(true);//ignor bezzer count
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				setFloat(tmp[i], "mix", 1.0);
				setFloat(tmp[i], "softness", 0.0, size_scale);
				ifSetCurve(tmp, i, frameCount, 2);
				setValue(tmp[i], "bendPositive", (readSByte() > 0), true);
				setBoolean(tmp[i], "compress", false);
				setBoolean(tmp[i], "stretch", false);
			}
			return;
		}
		function fp5 (tmp, frameCount) {
			readVarint(true);//ignor bezzer count
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				const flags = readByte();
				setTime(tmp[i]);
				let mix = 0;
				if (flags & 0x01) {
					if (flags & 0x02)
						mix = readFloat();
					else
						mix = 0;
				}
				setValue(tmp[i], "mix", mix, 1);
				setValue(tmp[i], "softness", ((flags & 0x04)? readFloat() : 0) * size_scale, 0);
				setValue(tmp[i], "bendPositive", (flags & 0x08) == 0x08, true);
				setValue(tmp[i], "compress", (flags & 0x10) == 0x10, false);
				setValue(tmp[i], "stretch", (flags & 0x20) == 0x20, false);

				if (i)
					setBezier((flags >> 6) & 0x03, tmp[i - 1], 2, time_scale, size_scale);
			}
			return;
		}
	}

	function tl_TF (n) {
		const fp = (function () {
			const f = {
				"3.1" : [g1, nop, 0], "3.4" : [g1, nop, 0], "3.5" : [g1, nop, 0],
				"3.6" : [g1, nop, 0], "3.7" : [g1, nop, 0], "3.8" : [g1, nop, 0],
				"4.0" : [g2, h1, 0], "4.1" : [g2, h1, 0], "4.2" : [g2, setValue, 0], "4.3" : [g2, setValue, 1]
			}
			const str = ["transform", "constraints"];
			const fz = f[version];
			const fx = fz[1];
			return [fz[0], str[fz[2]]];

			function g1 (tmp, frameCount) {
				for (let i = 0; i < frameCount; i++) {
					tmp[i] = new Object();
					setTime(tmp[i]);
					setFloat(tmp[i], "rotateMix", 1);
					setFloat(tmp[i], "translateMix", 1);
					setFloat(tmp[i], "scaleMix", 1);
					setFloat(tmp[i], "shearMix", 1);
					ifSetCurve(tmp, i, frameCount, 4);
				}
				return;
			}
			function g2 (tmp, frameCount) {
				readVarint(true);
				for (let i = 0; i < frameCount; i++) {
					tmp[i] = new Object();
					setTime(tmp[i]);
					setFloat(tmp[i], "mixRotate", 1.0);
					const mixX = readFloat();
					const mixY = readFloat();
					const mixScaleX = readFloat();
					const mixScaleY = readFloat();
					setValue(tmp[i], "mixX", mixX, 1.0);
					setValue(tmp[i], "mixY", mixY, mixX);
					setValue(tmp[i], "mixScaleX", mixScaleX, 1.0);
					fx(tmp[i], "mixScaleY", mixScaleY, mixScaleX);
					setFloat(tmp[i], "mixShearY", 1.0);
					ifSetCurve(tmp, i, frameCount, 6);
				}
				return;
			}
			function h1 (t, n, d, s) {
				setValue(t, n, d, 1.0);
			}
		})();

		const elm = new Object();
		for (let i = 0; i < n; i++) {
			const name = getName(fp[1]);
			const frameCount = readVarint(true);
			const arr = new Array(frameCount);
			fp[0](arr, frameCount);
			elm[name] = arr;
		}
		return ["transform", elm];
	}

	function tl_path (n) {
		const type_str = ["position", "spacing", "mix"];
		const position_table = { "fixed" : 0x01, "percent" : 0x02 };
		const spacing_table = { "length" : 0x01, "fixed" : 0x02, "percent" : 0x04, "proportional" : 0x08 };

		const version_flag = {
			"3.1" : 0x00, "3.4" : 0x00, "3.5" : 0x00, "3.6" : 0x00, "3.7" : 0x00,
			"3.8" : 0x02, "4.0" : 0x06, "4.1" : 0x06, "4.2" : 0x06, "4.3" : 0x07
		};
		const fp_arr = [[position, spacing, mix1], [position, spacing, mix2], nop, readVarint];
		const str_arr = ["path", "constraints", "paths", "path"];

		const vf = version_flag[version];
		const path_str = str_arr[vf & 0x01];
		const ret_str = str_arr[2 + ((vf >> 1) & 0x01)];
		const fp = fp_arr[(vf >> 2) & 0x01];
		const elm = new Object();
		for (let i = 0; i < n; i++) {
			const path = json[path_str][readVarint(true)];
			const name = path["name"];
			elm[name] = new Object();
			const m = readVarint(true);
			for (let j = 0; j < m; j++) {
				const type = readByte();
				const frameCount = readVarint(true);
				skip_bezier_count(true);
				elm[name][type_str[type]] = fp[type](path, frameCount);
			}
		}
		return [ret_str, elm];

		function position (path, frameCount) {
			const mode = get_positionMode(path);
			const s = (mode & 0x01)? size_scale : 1.0;
			return setTimeline1(frameCount, "position", 0.0, s);
		}

		function spacing (path, frameCount) {
			const mode = get_spacingMode(path);
			const s = (mode & 0x03)? size_scale : 1.0;
			return setTimeline1(frameCount, "spacing", 0.0, s);
		}

		function mix1 (path, frameCount) {
			const tmp = Array(frameCount);
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				setFloat(tmp[i], "rotateMix", 1.0);
				setFloat(tmp[i], "translateMix", 1.0);
				ifSetCurve(tmp, i, frameCount, 2);
			}
			return tmp;
		}

		function mix2 (path, frameCount) {
			const tmp = Array(frameCount);
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				setFloat(tmp[i], "mixRotate", 1.0);
				const mixX = readFloat();
				const mixY = readFloat();
				setValue(tmp[i], "mixX", mixX, 1.0);
				setValue(tmp[i], "mixY", mixY, mixX);
				ifSetCurve(tmp, i, frameCount, 3);
			}
			return tmp;
		}

		function get_positionMode (path) {
			if (!Object.hasOwn(path, "positionMode"))
				return 0x02;
			return position_table[path["positionMode"]];
		}
		function get_spacingMode (path) {
			if (!Object.hasOwn(path, "spacingMode"))
				return 0x01;
			return spacing_table[path["spacingMode"]];
		}
	}

	function tl_att (n) {
		const version_flag = {
			"3.1" : 0, "3.4" : 1, "3.5" : 1, "3.6" : 1, "3.7" : 1,
			"3.8" : 1, "4.0" : 2, "4.1" : 3, "4.2" : 3, "4.3" : 3
		};
		const sequence_tbl = ["hold", "once", "loop", "pingpong", "onceReverse", "loopReverse", "pingpongReverse"];
		const fp0 = (function () {
			const g1 = (version_flag[version] <= 1)? nop : ifSetCurve;
			const g2 = (version_flag[version] <= 1)? ifSetCurve : nop;
			const g3 = (version_flag[version] <= 2)? ext1 : ext2;
			return internal;

			function internal (elm, att_name, frameCount) {
				skip_bezier_count(true);
				const tmp = new Array(frameCount);
				for (let i = 0; i < frameCount; i++) {
					tmp[i] = new Object();
					setTime(tmp[i]);
					g1(tmp, i, frameCount, 1);
					const m = readVarint(true);
					if (m) {
						setVarint(tmp[i], "offset", 0, true);
						tmp[i]["vertices"] = new Array(m);
						for (let j = 0; j < m; j++)
							tmp[i]["vertices"][j] = size_scale * readFloat();
					}
					g2(tmp, i, frameCount, 1);
				}
				return g3(elm, att_name, tmp);
			}
			function ext1 (e, a, r) {
				e[a] = r;
				return;
			}
			function ext2 (e, a, r) {
				if (!Object.hasOwn(e, a))
					e[a] = new Object();
				e[a]["deform"] = r;
				return;
			}
		})();
		const TypReader = (version_flag[version] <= 2)? Zero : readByte;
		const ret_str = (function () {
			const t = version_flag[version];
			if (t == 0)
				return "ffd";
			if (t == 3)
				return "attachments";
			return "deform";
		})();
		const fp_arr = [fp0, fp1];

		const elm = new Object();
		for (let i = 0; i < n; i++) {
			const skin_name = getName("skins");
			if (!Object.hasOwn(elm, skin_name))
				elm[skin_name] = new Object();
			const m = readVarint(true);
			for (let j = 0; j < m; j++) {
				const slot_name = getName("slots");
				if (!Object.hasOwn(elm[skin_name], slot_name))
					elm[skin_name][slot_name] = new Object();
				const l = readVarint(true);
				for (let k = 0; k < l; k++) {
					const att_name = get_string();
					const type = TypReader();
					const frameCount = readVarint(true);
					fp_arr[type](elm[skin_name][slot_name], att_name, frameCount);
				}
			}
		}
		return [ret_str, elm];

		function fp1 (elm, att_name, frameCount) {
			const tmp = new Array(frameCount);
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
				const f = readUInt();
				setValue(tmp[i], "mode", sequence_tbl[f & 0x0f], "hold");
				setValue(tmp[i], "index", f >> 4, 0);
				setFloat(tmp[i], "delay", 0.0, time_scale);
			}
			if (!Object.hasOwn(elm, att_name))
				elm[att_name] = new Object();
			elm[att_name]["sequence"] = tmp;
			return;
		}
		function Zero () {
			return 0;
		}
	}

	function tl_phy (n) {
		const phy_str = { "4.2" : "physics", "4.3" : "constraints"};
		const str_arr = ["inertia", "strength", "damping", null, "mass", "wind", "gravity", "mix"];
		const def_arr = [1.0, 100.0, 1.0, null, 1.0, 0.0, 0.0, 1.0];

		const elm = new Object();
		for (let i = 0; i < n; i++) {
			const physics_name = getName(phy_str[version], true, -1);
			if (!Object.hasOwn(elm, physics_name))
				elm[physics_name] = new Object();
			const m = readVarint(true);
			for (let j = 0; j < m; j++) {
				const type = readByte();
				const frameCount = readVarint(true);
				if (type == 8)
					fp1(elm[physics_name], frameCount);
				else
					fp2(elm[physics_name], frameCount, type);
			}
		}

		return ["physics", elm];

		function fp1 (e, frameCount) {
			const tmp = new Array(frameCount);
			for (let i = 0; i < frameCount; i++) {
				tmp[i] = new Object();
				setTime(tmp[i]);
			}
			e["reset"] = tmp;
			return;
		}
		function fp2 (e, frameCount, type) {
			readVarint(true);
			e[str_arr[type]] = setTimeline1(frameCount, "value", def_arr[type]);
			return;
		}
	}

	function tl_sld (n) {
		const fp_arr = [sl_time, sl_mix];

		const elm = new Object();
		for (let i = 0; i < n; i++) {
			const name = getName("constraints");
			if (!Object.hasOwn(elm, name))
				elm[name] = new Object();
			const m = readVarint(true);
			for (let j = 0; j < m; j++) {
				const type = readByte();
				const frameCount = readVarint(true);
				readVarint(true);
				const tmp = fp_arr[type](frameCount);
				elm[name][tmp[0]] = tmp[1];
			}
		}
		return ["slider", elm];

		function sl_time (frameCount) {
			return ["time", setTimeline1(frameCount, "value", 0, time_scale)];
		}

		function sl_mix (frameCount) {
			return ["mix", setTimeline1(frameCount, "value", 0)];
		}
	}

	function tl_DO (n) {
		const elm = new Array(n);
		for (let i = 0; i < n; i++) {
			elm[i] = new Object();
			setTime(elm[i]);
			readDrawOrder(elm[i]);
		}
		return ["drawOrder", elm];
	}

	function tl_DOF (n) {
		const elm = new Array(n);
		for (let i = 0; i < n; i++) {
			elm[i] = new Object();
			const m = readVarint(true);
			if (m) {
				const slots = new Array(m);
				for (let j = 0; j < m; j++)
					slots[j] = getName("slots");
			}
			const l = readVarint(true);
			if (l) {
				const keys = new Array(l);
				for (let j = 0; j < l; j++) {
					keys[j] = new Object();
					setTime(keys[j]);
					readDrawOrder(keys[j]);
				}
			}
		}
		return ["drawOrderFolder", elm];
	}

	function tl_EV (n) {
		const arr1 = {
			"3.1" : Rstr1, "3.4" : Rstr1, "3.5" : Rstr1, "3.6" : Rstr1, "3.7" : Rstr1,
			"3.8" : Rstr1, "4.0" : Rstr1, "4.1" : Rstr1, "4.2" : Rstr2, "4.3" : Rstr2
		};
		const arr2 = {
			"3.1" : nop, "3.4" : nop, "3.5" : nop, "3.6" : nop, "3.7" : AL1,
			"3.8" : AL1, "4.0" : AL1, "4.1" : AL1, "4.2" : AL1, "4.3" : AL2
		};
		const readS = arr1[version];
		const readA = arr2[version];

		const elm = new Array(n);
		for (let i = 0; i < n; i++) {
			elm[i] = new Object();
			setTime(elm[i]);
			elm[i]["name"] = getName("events");
			const ev = json["events"][elm[i]["name"]];
			setVarint(elm[i], "int", ev["int"], false);
			setFloat(elm[i], "float", ev["float"]);
			const str = readS(ev);
			setValue(elm[i], "string", str, ev["string"]);
			readA(elm[i], ev);
		}
		return ["events", elm];

		function Rstr1 (ev) {
			return (readBoolean())? readString() : ev["string"];
		}
		function Rstr2 (ev) {
			return readString();
		}
		function AL1 (elm, ev) {
			if (Object.hasOwn(ev, "audio") && ev["audio"] != null) {
				setFloat(elm, "volume", 1);
				setFloat(elm, "balance", 0);
			}
			return;
		}
		function AL2 (elm, ev) {
			if (Object.hasOwn(ev, "audio") && ev["audio"] != null) {
				setFloat(elm, "volume", ev["volume"]);
				setFloat(elm, "balance", ev["balance"]);
			}
			return;
		}
	}
})();

//constraint 4.3
(function () {
	if (Object.hasOwn(json, "constraints") && json["constraints"].length > 0) {
		for (let i = 0; i < json["constraints"].length; i++) {
			const elm = json["constraints"][i];
			if (Object.hasOwn(elm, "type") && elm["type"] == "slider") {
				elm["animation"] = getName("animations");
			}
		}
	}
})();

console.log(JSON.stringify(json));
process.exit(1);
