-- phpMyAdmin SQL Dump
-- version 4.8.2
-- https://www.phpmyadmin.net/
--
-- Host: localhost:3306
-- Generation Time: Nov 11, 2026 at 05:00 AM
-- Server version: 10.1.34-MariaDB
-- PHP Version: 5.6.37

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
SET AUTOCOMMIT = 0;
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `mylib2020`
--

-- --------------------------------------------------------

--
-- Table structure for table `authority_control`
--

CREATE TABLE `authority_control` (
  `acid` int(11) NOT NULL,
  `ac_type` varchar(20) DEFAULT NULL,
  `call_nmbr1` varchar(20) DEFAULT NULL,
  `authority` text
) ENGINE=MyISAM DEFAULT CHARSET=tis620;

-- --------------------------------------------------------

--
-- Table structure for table `biblio`
--

CREATE TABLE `biblio` (
  `bibid` int(11) NOT NULL,
  `create_dt` datetime NOT NULL,
  `last_change_dt` datetime NOT NULL,
  `last_change_userid` int(11) NOT NULL,
  `material_cd` smallint(6) NOT NULL,
  `collection_cd` smallint(6) NOT NULL,
  `call_nmbr1` varchar(20) DEFAULT NULL,
  `call_nmbr2` varchar(20) DEFAULT NULL,
  `call_nmbr3` varchar(20) DEFAULT NULL,
  `title` text,
  `title_remainder` text,
  `responsibility_stmt` text,
  `author` text,
  `topic1` text,
  `topic2` text,
  `topic3` text,
  `topic4` text,
  `topic5` text,
  `opac_flg` char(1) NOT NULL,
  `has_cover` char(1) DEFAULT 'N'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `biblio_copy`
--

CREATE TABLE `biblio_copy` (
  `bibid` int(11) NOT NULL,
  `copyid` int(11) NOT NULL,
  `create_dt` datetime NOT NULL,
  `copy_desc` varchar(160) DEFAULT NULL,
  `barcode_nmbr` varchar(20) NOT NULL,
  `status_cd` char(3) NOT NULL,
  `status_begin_dt` datetime NOT NULL,
  `due_back_dt` date DEFAULT NULL,
  `mbrid` int(11) DEFAULT NULL,
  `renewal_count` tinyint(3) UNSIGNED NOT NULL,
  `branch_cd` int(11) DEFAULT NULL,
  `user_create` int(11) DEFAULT NULL,
  `user_action` int(11) DEFAULT NULL,
  `max_holding` int(11) DEFAULT '3'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `biblio_field`
--

CREATE TABLE `biblio_field` (
  `bibid` int(11) NOT NULL,
  `fieldid` int(11) NOT NULL,
  `tag` smallint(6) NOT NULL,
  `ind1_cd` char(1) DEFAULT NULL,
  `ind2_cd` char(1) DEFAULT NULL,
  `subfield_cd` char(1) NOT NULL,
  `field_data` text,
  `nmbr_tag` int(11) DEFAULT '0'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `biblio_hold`
--

CREATE TABLE `biblio_hold` (
  `bibid` int(11) NOT NULL,
  `copyid` int(11) NOT NULL,
  `holdid` int(11) NOT NULL,
  `hold_begin_dt` datetime NOT NULL,
  `mbrid` int(11) NOT NULL,
  `user_id` int(11) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `biblio_log`
--

CREATE TABLE `biblio_log` (
  `log_id` int(11) NOT NULL,
  `bibid` int(11) NOT NULL,
  `status` varchar(250) COLLATE utf8_unicode_ci DEFAULT NULL,
  `title` varchar(250) COLLATE utf8_unicode_ci DEFAULT NULL,
  `author` varchar(250) COLLATE utf8_unicode_ci DEFAULT NULL,
  `userid` int(11) DEFAULT NULL,
  `ip_address` varchar(250) COLLATE utf8_unicode_ci DEFAULT NULL,
  `time_log` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8 COLLATE=utf8_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `biblio_remove_hist`
--

CREATE TABLE `biblio_remove_hist` (
  `bibid` int(11) NOT NULL,
  `title` text NOT NULL,
  `author` text NOT NULL,
  `remove_dt` datetime NOT NULL,
  `remove_userid` int(11) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=tis620;

-- --------------------------------------------------------

--
-- Table structure for table `biblio_status_dm`
--

CREATE TABLE `biblio_status_dm` (
  `code` char(3) NOT NULL,
  `description` varchar(40) NOT NULL,
  `default_flg` char(1) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `biblio_status_hist`
--

CREATE TABLE `biblio_status_hist` (
  `bibid` int(11) NOT NULL,
  `copyid` int(11) NOT NULL,
  `status_cd` char(3) NOT NULL,
  `status_begin_dt` datetime NOT NULL,
  `due_back_dt` date DEFAULT NULL,
  `mbrid` int(11) DEFAULT NULL,
  `renewal_count` tinyint(3) UNSIGNED NOT NULL,
  `user_id` int(11) DEFAULT NULL,
  `book_recommend` int(1) DEFAULT '0'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `branch_dm`
--

CREATE TABLE `branch_dm` (
  `code` smallint(6) NOT NULL,
  `description` varchar(80) NOT NULL,
  `default_flg` varchar(50) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `calendar`
--

CREATE TABLE `calendar` (
  `cldrid` smallint(6) NOT NULL,
  `create_dt` date NOT NULL,
  `calendar_cd` smallint(6) DEFAULT NULL,
  `description` text
) ENGINE=MyISAM DEFAULT CHARSET=tis620;

-- --------------------------------------------------------

--
-- Table structure for table `calendar_dm`
--

CREATE TABLE `calendar_dm` (
  `code` smallint(6) NOT NULL,
  `description` varchar(255) NOT NULL,
  `default_flg` char(1) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=tis620;

-- --------------------------------------------------------

--
-- Table structure for table `checkout_privs`
--

CREATE TABLE `checkout_privs` (
  `material_cd` smallint(6) NOT NULL,
  `classification` smallint(6) NOT NULL,
  `checkout_limit` tinyint(3) UNSIGNED NOT NULL,
  `renewal_limit` tinyint(3) UNSIGNED NOT NULL DEFAULT '1'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `ci_sessions`
--

CREATE TABLE `ci_sessions` (
  `id` varchar(40) COLLATE utf8_unicode_ci NOT NULL,
  `ip_address` varchar(45) COLLATE utf8_unicode_ci NOT NULL,
  `timestamp` int(10) UNSIGNED NOT NULL DEFAULT '0',
  `data` blob NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8 COLLATE=utf8_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `collection_dm`
--

CREATE TABLE `collection_dm` (
  `code` smallint(6) NOT NULL,
  `description` varchar(80) NOT NULL,
  `default_flg` char(1) NOT NULL,
  `days_due_back` tinyint(3) UNSIGNED NOT NULL,
  `daily_late_fee` decimal(4,2) NOT NULL,
  `color1` varchar(7) DEFAULT NULL,
  `color2` varchar(7) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `com_logs`
--

CREATE TABLE `com_logs` (
  `id` int(11) NOT NULL,
  `member_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `degree_dept` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `full_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `objective` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `objective_detail` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `pc_number` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `usage_time` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `config_email`
--

CREATE TABLE `config_email` (
  `smtp_securesmtp` varchar(250) NOT NULL,
  `host` varchar(250) NOT NULL,
  `port` varchar(250) NOT NULL,
  `username` varchar(250) NOT NULL,
  `password` varchar(250) NOT NULL,
  `sender_name` varchar(250) NOT NULL,
  `smtp_auth` tinyint(1) NOT NULL DEFAULT '0'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `counter_detail`
--

CREATE TABLE `counter_detail` (
  `c_date` date NOT NULL,
  `bibid` int(11) NOT NULL,
  `num` int(11) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `counter_detail_main`
--

CREATE TABLE `counter_detail_main` (
  `c_date` datetime NOT NULL,
  `bibid` int(11) DEFAULT NULL,
  `ip_address` varchar(250) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `counter_keyword`
--

CREATE TABLE `counter_keyword` (
  `keyword` varchar(250) NOT NULL DEFAULT '',
  `num` int(11) DEFAULT '0',
  `yy` int(11) NOT NULL DEFAULT '0',
  `mm` int(11) NOT NULL DEFAULT '0',
  `option` varchar(50) NOT NULL DEFAULT 'title'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `counter_main`
--

CREATE TABLE `counter_main` (
  `c_date` date NOT NULL,
  `site_id` int(11) NOT NULL DEFAULT '0',
  `num` int(11) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `cover_options`
--

CREATE TABLE `cover_options` (
  `aws_key` varchar(50) DEFAULT NULL,
  `aws_secret_key` varchar(50) DEFAULT NULL,
  `aws_account_id` varchar(50) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `cutter`
--

CREATE TABLE `cutter` (
  `theName` varchar(32) NOT NULL DEFAULT '',
  `theNmbr` mediumint(9) NOT NULL DEFAULT '0'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------



--
-- Table structure for table `iqra_lucky_reader`
--

CREATE TABLE `iqra_lucky_reader` (
  `id` int(11) NOT NULL,
  `mbrid` int(11) NOT NULL COMMENT 'รหัสสมาชิก',
  `checkout_date` datetime NOT NULL COMMENT 'วันเวลาที่ยืม',
  `sequence_number` int(11) NOT NULL COMMENT 'ลำดับที่',
  `is_lucky` tinyint(1) NOT NULL DEFAULT '0' COMMENT 'เป็นผู้โชคดีหรือไม่ (1=ใช่, 0=ไม่ใช่)',
  `book_barcode` varchar(30) NOT NULL COMMENT 'บาร์โค้ดหนังสือ'
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `lookup_hosts`
--

CREATE TABLE `lookup_hosts` (
  `id` int(10) UNSIGNED NOT NULL,
  `seq` tinyint(4) NOT NULL,
  `active` enum('y','n') NOT NULL DEFAULT 'n',
  `host` varchar(50) NOT NULL,
  `name` varchar(100) NOT NULL,
  `db` varchar(20) NOT NULL,
  `user` varchar(20) DEFAULT NULL,
  `pw` varchar(20) DEFAULT NULL,
  `charset` varchar(20) NOT NULL DEFAULT ''
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `lookup_manual`
--

CREATE TABLE `lookup_manual` (
  `qmid` int(11) NOT NULL,
  `isbn` varchar(10) NOT NULL,
  `created` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `hits` tinyint(4) NOT NULL DEFAULT '1'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `lookup_queue`
--

CREATE TABLE `lookup_queue` (
  `qid` int(11) NOT NULL,
  `isbn` varchar(10) NOT NULL,
  `status` enum('queue','manual','publish','copy','cover') NOT NULL DEFAULT 'queue',
  `updated` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `tries` tinyint(4) NOT NULL DEFAULT '0',
  `amount` smallint(6) NOT NULL DEFAULT '1'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `lookup_settings`
--

CREATE TABLE `lookup_settings` (
  `protocol` enum('YAZ','SRU') NOT NULL DEFAULT 'YAZ',
  `max_hits` tinyint(4) NOT NULL DEFAULT '25',
  `keep_dashes` enum('y','n') NOT NULL DEFAULT 'n',
  `callNmbr_type` enum('LoC','Dew','UDC','local') NOT NULL DEFAULT 'Dew',
  `auto_dewey` enum('y','n') NOT NULL DEFAULT 'y',
  `default_dewey` varchar(10) NOT NULL DEFAULT '813.52',
  `auto_cutter` enum('y','n') NOT NULL DEFAULT 'y',
  `cutter_type` enum('LoC','CS3') NOT NULL DEFAULT 'CS3',
  `cutter_word` tinyint(4) NOT NULL DEFAULT '1',
  `auto_collect` enum('y','n') NOT NULL DEFAULT 'y',
  `fiction_name` varchar(10) NOT NULL DEFAULT 'Fiction',
  `fiction_code` tinyint(4) NOT NULL DEFAULT '1',
  `fiction_loc` varchar(255) NOT NULL DEFAULT 'PQ PR PS PT PU PV PW PX PY PZ',
  `fiction_dewey` varchar(255) NOT NULL DEFAULT '813 823',
  `cron_url` text
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `lost_book_reports`
--

CREATE TABLE `lost_book_reports` (
  `report_id` int(11) NOT NULL COMMENT 'เลขที่เอกสาร ID (รันอัตโนมัติ)',
  `report_no` varchar(50) NOT NULL COMMENT 'เลขที่เอกสาร (เช่น LST-20260625-001)',
  `report_date` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'วันที่แจ้ง',
  `mbrid` int(11) NOT NULL COMMENT 'รหัสสมาชิก (อ้างอิงตาราง member)',
  `barcode_nmbr` varchar(50) NOT NULL COMMENT 'รหัสบาร์โค้ดหนังสือ (อ้างอิงตาราง biblio_copy)',
  `reason` enum('lost','damaged') NOT NULL COMMENT 'สาเหตุ: lost=สูญหาย, damaged=ชำรุด',
  `has_fine` tinyint(1) NOT NULL DEFAULT '0' COMMENT 'มีค่าปรับหรือไม่ 0=ไม่มี, 1=มี',
  `overdue_days` int(11) DEFAULT '0' COMMENT 'จำนวนวันเกินกำหนด',
  `fine_amount` decimal(10,2) DEFAULT '0.00' COMMENT 'จำนวนค่าปรับ',
  `intention` enum('pay_fine','replace_book') NOT NULL COMMENT 'ความประสงค์: pay_fine=ชำระค่าปรับชดใช้, replace_book=หาหนังสือมาทดแทน',
  `payment_status` enum('paid','unpaid','returned_book') NOT NULL DEFAULT 'unpaid' COMMENT 'สถานะการชำระ',
  `payment_method` enum('transfer','cash','other') DEFAULT NULL COMMENT 'รูปแบบการจ่าย',
  `staff_id` int(11) NOT NULL COMMENT 'ผู้ให้บริการ (อ้างอิงตาราง staff/user)',
  `report_status` enum('pending','completed','cancelled') NOT NULL DEFAULT 'pending' COMMENT 'สถานะการทำรายการ'
) ENGINE=InnoDB DEFAULT CHARSET=utf8 COMMENT='ตารางเก็บข้อมูลแจ้งหนังสือสูญหาย/ชำรุด';

-- --------------------------------------------------------

--
-- Table structure for table `material_type_dm`
--

CREATE TABLE `material_type_dm` (
  `code` smallint(6) NOT NULL,
  `description` varchar(40) NOT NULL,
  `default_flg` char(1) NOT NULL,
  `image_file` varchar(128) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `material_usmarc_xref`
--

CREATE TABLE `material_usmarc_xref` (
  `xref_id` int(11) NOT NULL,
  `materialCd` int(11) NOT NULL DEFAULT '0',
  `tag` char(3) NOT NULL DEFAULT '',
  `subfieldCd` char(1) NOT NULL DEFAULT '',
  `descr` varchar(64) NOT NULL DEFAULT '',
  `required` char(1) NOT NULL DEFAULT '',
  `cntrltype` char(1) NOT NULL DEFAULT ''
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `mbr_classify_dm`
--

CREATE TABLE `mbr_classify_dm` (
  `code` smallint(6) NOT NULL,
  `description` varchar(40) NOT NULL,
  `default_flg` char(1) NOT NULL,
  `max_fines` decimal(4,2) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `mbr_degree_dm`
--

CREATE TABLE `mbr_degree_dm` (
  `code` smallint(6) NOT NULL,
  `description` varchar(40) NOT NULL,
  `default_flg` char(1) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=tis620;

-- --------------------------------------------------------

--
-- Table structure for table `member`
--

CREATE TABLE `member` (
  `mbrid` int(11) NOT NULL,
  `barcode_nmbr` varchar(20) NOT NULL,
  `create_dt` datetime NOT NULL,
  `last_change_dt` datetime NOT NULL,
  `last_change_userid` int(11) NOT NULL,
  `last_name` varchar(50) NOT NULL,
  `first_name` varchar(50) NOT NULL,
  `address` text,
  `home_phone` varchar(15) DEFAULT NULL,
  `work_phone` varchar(15) DEFAULT NULL,
  `email` varchar(128) DEFAULT NULL,
  `classification` smallint(6) NOT NULL,
  `class` varchar(100) CHARACTER SET utf8 COLLATE utf8_unicode_ci DEFAULT NULL,
  `is_active` char(1) DEFAULT 'Y',
  `last_activity_dt` datetime NOT NULL,
  `username` text,
  `password` text,
  `pre_name` varchar(50) NOT NULL,
  `degree` varchar(100) DEFAULT NULL,
  `image_url` text,
  `sex` varchar(50) DEFAULT NULL,
  `nickname` varchar(50) DEFAULT NULL,
  `age` varchar(3) DEFAULT NULL,
  `workplace` varchar(250) DEFAULT NULL,
  `academy` varchar(250) DEFAULT NULL,
  `expdate` date DEFAULT NULL,
  `nfc` varchar(500) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `member_account`
--

CREATE TABLE `member_account` (
  `mbrid` int(11) NOT NULL,
  `transid` int(11) NOT NULL,
  `create_dt` datetime NOT NULL,
  `create_userid` int(11) NOT NULL,
  `transaction_type_cd` char(2) NOT NULL,
  `amount` decimal(8,2) NOT NULL,
  `description` varchar(128) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `member_fields`
--

CREATE TABLE `member_fields` (
  `mbrid` int(11) NOT NULL,
  `code` varchar(16) NOT NULL,
  `data` text NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `member_fields_dm`
--

CREATE TABLE `member_fields_dm` (
  `code` varchar(16) NOT NULL,
  `description` char(32) NOT NULL,
  `default_flg` char(1) NOT NULL,
  `f_order` int(11) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `menu`
--

CREATE TABLE `menu` (
  `id` int(11) NOT NULL,
  `name` text,
  `detail` text,
  `parent_id` int(11) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `menu_name`
--

CREATE TABLE `menu_name` (
  `id` int(11) NOT NULL,
  `menu_name` text
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `mylib_recommend`
--

CREATE TABLE `mylib_recommend` (
  `bibid` int(11) NOT NULL DEFAULT '0',
  `date_entry` datetime DEFAULT NULL,
  `r_order` int(2) DEFAULT NULL,
  `data_month` int(2) NOT NULL,
  `data_year` int(4) NOT NULL,
  `recommend_code` varchar(250) DEFAULT NULL,
  `no_code` int(11) DEFAULT '0'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `notice_form_log`
--

CREATE TABLE `notice_form_log` (
  `id` int(11) NOT NULL,
  `mbrid` int(11) NOT NULL,
  `notice_type` varchar(50) DEFAULT 'has_fines',
  `total_amount` decimal(10,2) DEFAULT '0.00',
  `print_date` datetime DEFAULT CURRENT_TIMESTAMP
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `ref_call_nmbr`
--

CREATE TABLE `ref_call_nmbr` (
  `id` int(11) NOT NULL,
  `number` varchar(255) DEFAULT NULL,
  `name` varchar(255) DEFAULT NULL,
  `parent` int(11) NOT NULL DEFAULT '0'
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `session`
--

CREATE TABLE `session` (
  `userid` int(5) NOT NULL,
  `last_updated_dt` datetime NOT NULL,
  `token` int(5) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `settings`
--

CREATE TABLE `settings` (
  `library_name` varchar(128) DEFAULT NULL,
  `library_image_url` text,
  `use_image_flg` char(1) NOT NULL,
  `library_hours` varchar(128) DEFAULT NULL,
  `library_phone` varchar(40) DEFAULT NULL,
  `library_url` text,
  `opac_url` text,
  `session_timeout` smallint(6) NOT NULL,
  `items_per_page` tinyint(4) NOT NULL,
  `version` varchar(10) NOT NULL,
  `themeid` smallint(6) NOT NULL,
  `purge_history_after_months` smallint(6) NOT NULL,
  `block_checkouts_when_fines_due` char(1) NOT NULL,
  `hold_max_days` smallint(6) NOT NULL,
  `locale` varchar(8) NOT NULL,
  `charset` varchar(20) DEFAULT NULL,
  `html_lang_attr` varchar(8) DEFAULT NULL,
  `font_normal` varchar(20) DEFAULT 'THSarabunNew',
  `font_size` tinyint(3) DEFAULT '14',
  `inactive_member_after_days` smallint(6) DEFAULT '90',
  `is_holiday` char(1) DEFAULT NULL,
  `openMonday` char(1) DEFAULT NULL,
  `openTuesday` char(1) DEFAULT NULL,
  `openWednesday` char(1) DEFAULT NULL,
  `openThursday` char(1) DEFAULT NULL,
  `openFriday` char(1) DEFAULT NULL,
  `openSaturday` char(1) DEFAULT NULL,
  `openSunday` char(1) DEFAULT NULL,
  `borrow_use_holiday` int(1) DEFAULT '0',
  `email_settings` varchar(250) DEFAULT NULL,
  `recommend_hld` int(1) DEFAULT '0',
  `text_card` text,
  `max_date_borrow_new_book` int(11) DEFAULT '7',
  `max_date_borrow_recommend` int(11) DEFAULT '7',
  `status` int(11) DEFAULT '1',
  `footer` text,
  `show_datetime` int(11) DEFAULT '1'
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `settings_sbs`
--

CREATE TABLE `settings_sbs` (
  `fld_id` varchar(100) NOT NULL,
  `fld_value` varchar(250) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `staff`
--

CREATE TABLE `staff` (
  `userid` int(11) NOT NULL,
  `create_dt` datetime NOT NULL,
  `last_change_dt` datetime NOT NULL,
  `last_change_userid` int(11) NOT NULL,
  `username` varchar(20) NOT NULL,
  `pwd` char(32) NOT NULL,
  `last_name` varchar(30) NOT NULL,
  `first_name` varchar(30) DEFAULT NULL,
  `suspended_flg` char(1) NOT NULL,
  `admin_flg` char(1) NOT NULL,
  `circ_flg` char(1) NOT NULL,
  `circ_mbr_flg` char(1) NOT NULL,
  `catalog_flg` char(1) NOT NULL,
  `reports_flg` char(1) NOT NULL,
  `grp_id` int(11) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `staff_group`
--

CREATE TABLE `staff_group` (
  `grp_id` int(11) NOT NULL,
  `create_dt` datetime NOT NULL,
  `last_change_dt` datetime NOT NULL,
  `last_change_userid` int(11) NOT NULL,
  `group_name` varchar(30) DEFAULT NULL,
  `suspended_flg` char(1) NOT NULL,
  `admin_flg` char(1) NOT NULL,
  `circ_flg` char(1) NOT NULL,
  `circ_mbr_flg` char(1) NOT NULL,
  `catalog_flg` char(1) NOT NULL,
  `reports_flg` char(1) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `theme`
--

CREATE TABLE `theme` (
  `themeid` smallint(6) NOT NULL,
  `theme_name` varchar(40) NOT NULL,
  `title_bg` varchar(20) NOT NULL,
  `title_font_face` varchar(128) NOT NULL,
  `title_font_size` tinyint(4) NOT NULL,
  `title_font_bold` char(1) NOT NULL,
  `title_font_color` varchar(20) NOT NULL,
  `title_align` varchar(30) NOT NULL,
  `primary_bg` varchar(20) NOT NULL,
  `primary_font_face` varchar(128) NOT NULL,
  `primary_font_size` tinyint(4) NOT NULL,
  `primary_font_color` varchar(20) NOT NULL,
  `primary_link_color` varchar(20) NOT NULL,
  `primary_error_color` varchar(20) NOT NULL,
  `alt1_bg` varchar(20) NOT NULL,
  `alt1_font_face` varchar(128) NOT NULL,
  `alt1_font_size` tinyint(4) NOT NULL,
  `alt1_font_color` varchar(20) NOT NULL,
  `alt1_link_color` varchar(20) NOT NULL,
  `alt2_bg` varchar(20) NOT NULL,
  `alt2_font_face` varchar(128) NOT NULL,
  `alt2_font_size` tinyint(4) NOT NULL,
  `alt2_font_color` varchar(20) NOT NULL,
  `alt2_link_color` varchar(20) NOT NULL,
  `alt2_font_bold` char(1) NOT NULL,
  `border_color` varchar(20) NOT NULL,
  `border_width` tinyint(4) NOT NULL,
  `table_padding` tinyint(4) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `transaction_type_dm`
--

CREATE TABLE `transaction_type_dm` (
  `code` char(2) NOT NULL,
  `description` varchar(40) NOT NULL,
  `default_flg` char(1) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `usage_statistic`
--

CREATE TABLE `usage_statistic` (
  `barcode_nmbr` varchar(20) NOT NULL,
  `full_name` varchar(200) DEFAULT NULL,
  `classification` smallint(6) DEFAULT NULL,
  `degree` varchar(100) DEFAULT NULL,
  `create_dt` datetime NOT NULL,
  `status_cd` enum('in','out') NOT NULL DEFAULT 'in',
  `renewal_count` int(10) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=tis620;

-- --------------------------------------------------------

--
-- Table structure for table `usmarc_block_dm`
--

CREATE TABLE `usmarc_block_dm` (
  `block_nmbr` tinyint(4) NOT NULL,
  `description` varchar(80) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `usmarc_indicator_dm`
--

CREATE TABLE `usmarc_indicator_dm` (
  `tag` smallint(6) NOT NULL,
  `indicator_nmbr` tinyint(4) NOT NULL,
  `indicator_cd` char(1) NOT NULL,
  `description` varchar(80) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `usmarc_subfield_dm`
--

CREATE TABLE `usmarc_subfield_dm` (
  `tag` smallint(6) NOT NULL,
  `subfield_cd` char(1) NOT NULL,
  `description` varchar(80) NOT NULL,
  `repeatable_flg` char(1) NOT NULL,
  `name_lable_opac` text,
  `name_lable_admin` text
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- --------------------------------------------------------

--
-- Table structure for table `usmarc_tag_dm`
--

CREATE TABLE `usmarc_tag_dm` (
  `block_nmbr` tinyint(4) NOT NULL,
  `tag` smallint(6) NOT NULL,
  `description` varchar(80) NOT NULL,
  `ind1_description` varchar(80) NOT NULL,
  `ind2_description` varchar(80) NOT NULL,
  `repeatable_flg` char(1) NOT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

--
-- Indexes for dumped tables
--

--
-- Indexes for table `authority_control`
--
ALTER TABLE `authority_control`
  ADD PRIMARY KEY (`acid`);

--
-- Indexes for table `biblio`
--
ALTER TABLE `biblio`
  ADD PRIMARY KEY (`bibid`);

--
-- Indexes for table `biblio_copy`
--
ALTER TABLE `biblio_copy`
  ADD PRIMARY KEY (`bibid`,`copyid`),
  ADD KEY `barcode_index` (`barcode_nmbr`),
  ADD KEY `mbr_index` (`mbrid`);

--
-- Indexes for table `biblio_field`
--
ALTER TABLE `biblio_field`
  ADD PRIMARY KEY (`bibid`,`fieldid`);

--
-- Indexes for table `biblio_hold`
--
ALTER TABLE `biblio_hold`
  ADD PRIMARY KEY (`bibid`,`copyid`,`holdid`),
  ADD KEY `mbr_index` (`mbrid`);

--
-- Indexes for table `biblio_log`
--
ALTER TABLE `biblio_log`
  ADD PRIMARY KEY (`log_id`);

--
-- Indexes for table `biblio_remove_hist`
--
ALTER TABLE `biblio_remove_hist`
  ADD KEY `bibid` (`bibid`),
  ADD KEY `remove_userid` (`remove_userid`);

--
-- Indexes for table `biblio_status_dm`
--
ALTER TABLE `biblio_status_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `biblio_status_hist`
--
ALTER TABLE `biblio_status_hist`
  ADD KEY `mbr_index` (`mbrid`),
  ADD KEY `copy_index` (`bibid`,`copyid`);

--
-- Indexes for table `branch_dm`
--
ALTER TABLE `branch_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `calendar`
--
ALTER TABLE `calendar`
  ADD PRIMARY KEY (`cldrid`);

--
-- Indexes for table `calendar_dm`
--
ALTER TABLE `calendar_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `checkout_privs`
--
ALTER TABLE `checkout_privs`
  ADD PRIMARY KEY (`material_cd`,`classification`);

--
-- Indexes for table `ci_sessions`
--
ALTER TABLE `ci_sessions`
  ADD PRIMARY KEY (`id`),
  ADD KEY `ci_sessions_timestamp` (`timestamp`);

--
-- Indexes for table `collection_dm`
--
ALTER TABLE `collection_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `com_logs`
--
ALTER TABLE `com_logs`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `counter_detail`
--
ALTER TABLE `counter_detail`
  ADD PRIMARY KEY (`c_date`,`bibid`);

--
-- Indexes for table `counter_keyword`
--
ALTER TABLE `counter_keyword`
  ADD PRIMARY KEY (`keyword`,`yy`,`mm`,`option`);

--
-- Indexes for table `counter_main`
--
ALTER TABLE `counter_main`
  ADD PRIMARY KEY (`c_date`,`site_id`);

--
-- Indexes for table `cutter`
--
ALTER TABLE `cutter`
  ADD PRIMARY KEY (`theName`);

--
-- Indexes for table `email_log_send`
--
ALTER TABLE `email_log_send`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `email_template`
--
ALTER TABLE `email_template`
  ADD PRIMARY KEY (`id`),
  ADD KEY `id` (`id`),
  ADD KEY `f_order` (`f_order`);

--
-- Indexes for table `email_wait_send`
--
ALTER TABLE `email_wait_send`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `iqra_lucky_reader`
--
ALTER TABLE `iqra_lucky_reader`
  ADD PRIMARY KEY (`id`),
  ADD KEY `mbrid_idx` (`mbrid`),
  ADD KEY `seq_idx` (`sequence_number`);

--
-- Indexes for table `lookup_hosts`
--
ALTER TABLE `lookup_hosts`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `lookup_manual`
--
ALTER TABLE `lookup_manual`
  ADD PRIMARY KEY (`qmid`);

--
-- Indexes for table `lookup_queue`
--
ALTER TABLE `lookup_queue`
  ADD PRIMARY KEY (`qid`);

--
-- Indexes for table `lost_book_reports`
--
ALTER TABLE `lost_book_reports`
  ADD PRIMARY KEY (`report_id`),
  ADD UNIQUE KEY `report_no` (`report_no`),
  ADD KEY `mbrid` (`mbrid`),
  ADD KEY `barcode_nmbr` (`barcode_nmbr`);

--
-- Indexes for table `material_type_dm`
--
ALTER TABLE `material_type_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `material_usmarc_xref`
--
ALTER TABLE `material_usmarc_xref`
  ADD PRIMARY KEY (`xref_id`);

--
-- Indexes for table `mbr_classify_dm`
--
ALTER TABLE `mbr_classify_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `mbr_degree_dm`
--
ALTER TABLE `mbr_degree_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `member`
--
ALTER TABLE `member`
  ADD PRIMARY KEY (`mbrid`) USING BTREE;

--
-- Indexes for table `member_account`
--
ALTER TABLE `member_account`
  ADD PRIMARY KEY (`mbrid`,`transid`);

--
-- Indexes for table `member_fields`
--
ALTER TABLE `member_fields`
  ADD PRIMARY KEY (`mbrid`,`code`),
  ADD KEY `code_index` (`code`);

--
-- Indexes for table `member_fields_dm`
--
ALTER TABLE `member_fields_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `menu`
--
ALTER TABLE `menu`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `menu_name`
--
ALTER TABLE `menu_name`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `mylib_recommend`
--
ALTER TABLE `mylib_recommend`
  ADD PRIMARY KEY (`bibid`,`data_month`,`data_year`);

--
-- Indexes for table `notice_form_log`
--
ALTER TABLE `notice_form_log`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `ref_call_nmbr`
--
ALTER TABLE `ref_call_nmbr`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `settings_sbs`
--
ALTER TABLE `settings_sbs`
  ADD PRIMARY KEY (`fld_id`);

--
-- Indexes for table `staff`
--
ALTER TABLE `staff`
  ADD PRIMARY KEY (`userid`);

--
-- Indexes for table `staff_group`
--
ALTER TABLE `staff_group`
  ADD PRIMARY KEY (`grp_id`);

--
-- Indexes for table `theme`
--
ALTER TABLE `theme`
  ADD PRIMARY KEY (`themeid`);

--
-- Indexes for table `transaction_type_dm`
--
ALTER TABLE `transaction_type_dm`
  ADD PRIMARY KEY (`code`);

--
-- Indexes for table `usage_statistic`
--
ALTER TABLE `usage_statistic`
  ADD KEY `mbr_index` (`barcode_nmbr`);

--
-- Indexes for table `usmarc_block_dm`
--
ALTER TABLE `usmarc_block_dm`
  ADD PRIMARY KEY (`block_nmbr`);

--
-- Indexes for table `usmarc_indicator_dm`
--
ALTER TABLE `usmarc_indicator_dm`
  ADD PRIMARY KEY (`tag`,`indicator_nmbr`,`indicator_cd`);

--
-- Indexes for table `usmarc_subfield_dm`
--
ALTER TABLE `usmarc_subfield_dm`
  ADD PRIMARY KEY (`tag`,`subfield_cd`);

--
-- Indexes for table `usmarc_tag_dm`
--
ALTER TABLE `usmarc_tag_dm`
  ADD PRIMARY KEY (`block_nmbr`,`tag`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `authority_control`
--
ALTER TABLE `authority_control`
  MODIFY `acid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `biblio`
--
ALTER TABLE `biblio`
  MODIFY `bibid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `biblio_copy`
--
ALTER TABLE `biblio_copy`
  MODIFY `copyid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `biblio_field`
--
ALTER TABLE `biblio_field`
  MODIFY `fieldid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `biblio_hold`
--
ALTER TABLE `biblio_hold`
  MODIFY `holdid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `biblio_log`
--
ALTER TABLE `biblio_log`
  MODIFY `log_id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `branch_dm`
--
ALTER TABLE `branch_dm`
  MODIFY `code` smallint(6) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `calendar`
--
ALTER TABLE `calendar`
  MODIFY `cldrid` smallint(6) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `calendar_dm`
--
ALTER TABLE `calendar_dm`
  MODIFY `code` smallint(6) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `collection_dm`
--
ALTER TABLE `collection_dm`
  MODIFY `code` smallint(6) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `com_logs`
--
ALTER TABLE `com_logs`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `email_log_send`
--
ALTER TABLE `email_log_send`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `email_template`
--
ALTER TABLE `email_template`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `email_wait_send`
--
ALTER TABLE `email_wait_send`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `iqra_lucky_reader`
--
ALTER TABLE `iqra_lucky_reader`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `lookup_hosts`
--
ALTER TABLE `lookup_hosts`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `lookup_manual`
--
ALTER TABLE `lookup_manual`
  MODIFY `qmid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `lookup_queue`
--
ALTER TABLE `lookup_queue`
  MODIFY `qid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `lost_book_reports`
--
ALTER TABLE `lost_book_reports`
  MODIFY `report_id` int(11) NOT NULL AUTO_INCREMENT COMMENT 'เลขที่เอกสาร ID (รันอัตโนมัติ)';

--
-- AUTO_INCREMENT for table `material_type_dm`
--
ALTER TABLE `material_type_dm`
  MODIFY `code` smallint(6) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `material_usmarc_xref`
--
ALTER TABLE `material_usmarc_xref`
  MODIFY `xref_id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `mbr_classify_dm`
--
ALTER TABLE `mbr_classify_dm`
  MODIFY `code` smallint(6) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `mbr_degree_dm`
--
ALTER TABLE `mbr_degree_dm`
  MODIFY `code` smallint(6) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `member`
--
ALTER TABLE `member`
  MODIFY `mbrid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `member_account`
--
ALTER TABLE `member_account`
  MODIFY `transid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `menu`
--
ALTER TABLE `menu`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `menu_name`
--
ALTER TABLE `menu_name`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `notice_form_log`
--
ALTER TABLE `notice_form_log`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `ref_call_nmbr`
--
ALTER TABLE `ref_call_nmbr`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `staff`
--
ALTER TABLE `staff`
  MODIFY `userid` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `staff_group`
--
ALTER TABLE `staff_group`
  MODIFY `grp_id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `theme`
--
ALTER TABLE `theme`
  MODIFY `themeid` smallint(6) NOT NULL AUTO_INCREMENT;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
